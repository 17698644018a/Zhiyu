using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Net.Security;
using System.Security.Authentication;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Linq;
using System.Collections.Generic;

internal static class PublicPage {
    const int Max=768*1024;
    static Regex Pattern(string pattern) {
        return new Regex(pattern,RegexOptions.IgnoreCase|RegexOptions.Singleline|RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(250));
    }
    internal static bool Allowed(string url) {
        try {
            Uri u;
            if(String.IsNullOrWhiteSpace(url)||url.Length>2048||url.IndexOf("%5c",StringComparison.OrdinalIgnoreCase)>=0||url.Any(c=>Char.IsControl(c)||Char.IsWhiteSpace(c))||
               url.IndexOfAny(new[]{'\\','"','<','>'})>=0||!Uri.TryCreate(url,UriKind.Absolute,out u)||
               !(u.Scheme=="https"||u.Scheme=="http")||!u.IsDefaultPort||u.UserInfo.Length!=0||
               u.HostNameType!=UriHostNameType.Dns||u.IsLoopback)return false;
            var host=u.IdnHost;
            if(host.Length>253||!Pattern(@"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$").IsMatch(host)||
               Pattern(@"\.(?:local|localdomain|lan|internal|localhost|home|corp|onion|test|invalid|arpa|intranet)$").IsMatch(host))return false;
            var path=Uri.UnescapeDataString(u.PathAndQuery+u.Fragment);
            if(path.Any(Char.IsControl)||path.Contains("\\"))return false;
            return !Pattern(@"(?:token|secret|password|passwd|credential|session|api[-_]?key|authorization|signature|bearer|cookie|[?&#/;](?:auth|sid|sig|code|key|pwd|jwt|ticket|access|invite|pass|authkey|private_key|client_key|sso|samlresponse|assertion|x-amz-[a-z-]+)[=/:]|[a-z0-9_-]{48,}|%[0-9a-f]{2})").IsMatch(path);
        }catch(Exception){return false;}
    }
    internal static bool PublicIP(IPAddress address) {
        if(address.AddressFamily!=AddressFamily.InterNetwork)return false;
        byte[] p=address.GetAddressBytes();
        int a=p[0],b=p[1];
        return a!=0&&a!=10&&a!=127&&a<224&&!(a==100&&b>=64&&b<=127)&&
            !(a==169&&b==254)&&!(a==172&&b>=16&&b<=31)&&!(a==192&&(b==0||b==168||b==88))&&
            !(a==198&&(b==18||b==19||b==51))&&!(a==203&&b==0&&p[2]==113)&&
            !address.Equals(IPAddress.Parse("168.63.129.16"));
    }
    internal static async Task<string[]> ReadAsync(string url) {
        using(var stop=new CancellationTokenSource()){
            var job=Task.Run(()=>Fetch(url,stop.Token));
            if(await Task.WhenAny(job,Task.Delay(18000)).ConfigureAwait(false)!=job){
                stop.Cancel();
                Observe(job);
                throw new TimeoutException();
            }
            return await job.ConfigureAwait(false);
        }
    }
    static void Observe(Task task){
        task.ContinueWith(t=>{var ignored=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);
    }
    static string[] Fetch(string url,CancellationToken cancel){
        for(int hop=0;hop<=3;hop++){
            cancel.ThrowIfCancellationRequested();
            if(!Allowed(url))throw new InvalidDataException();
            var u=new Uri(url);
            if(u.Scheme!="https"||u.Query!=""||u.Fragment!="")throw new InvalidDataException();
            var host=u.IdnHost;
            var ips=Dns.GetHostAddresses(host+".").Where(x=>x.AddressFamily==AddressFamily.InterNetwork).ToArray();
            if(ips.Length==0||!ips.All(PublicIP))throw new InvalidDataException();
            cancel.ThrowIfCancellationRequested();
            // Pin the checked address, but authenticate TLS against the original hostname.
            using(var client=new TcpClient(AddressFamily.InterNetwork))
            using(cancel.Register(client.Close)){
                client.ReceiveTimeout=10000;client.SendTimeout=5000;
                client.Connect(ips[0],443);
                using(var stream=new SslStream(client.GetStream(),false)){
                    stream.AuthenticateAsClient(host,null,SslProtocols.None,true);
                    var bytes=Encoding.ASCII.GetBytes("GET "+u.AbsolutePath+" HTTP/1.1\r\nHost: "+host+
                        "\r\nUser-Agent: MuseGlass/1.5\r\nAccept: text/html\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n");
                    stream.Write(bytes,0,bytes.Length);
                    using(var input=new BufferedStream(stream,8192)){
                        int budget=32768;
                        var status=Line(input,ref budget).Split(' ');
                        if(status.Length<2)throw new InvalidDataException();
                        var headers=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
                        string line;
                        while((line=Line(input,ref budget))!=""){
                            int i=line.IndexOf(':');
                            if(i<1)throw new InvalidDataException();
                            string key=line.Substring(0,i);
                            if(headers.ContainsKey(key)&&new[]{"Location","Content-Length","Transfer-Encoding","Content-Type"}.Contains(key,StringComparer.OrdinalIgnoreCase))throw new InvalidDataException();
                            headers[key]=line.Substring(i+1).Trim();
                        }
                        if(new[]{"301","302","303","307","308"}.Contains(status[1])){
                            url=new Uri(u,headers["Location"]).AbsoluteUri;
                            continue;
                        }
                        if(status[1]!="200"||headers.ContainsKey("Content-Encoding")||
                           !Pattern(@"^text/html(?:;|$)").IsMatch(headers["Content-Type"]))throw new InvalidDataException();
                        string transfer,length;
                        bool chunked=headers.TryGetValue("Transfer-Encoding",out transfer);
                        if(chunked&&(headers.ContainsKey("Content-Length")||!String.Equals(transfer,"chunked",StringComparison.OrdinalIgnoreCase)))throw new InvalidDataException();
                        int remaining=headers.TryGetValue("Content-Length",out length)?Int32.Parse(length):Max;
                        if(remaining<0||remaining>Max)throw new InvalidDataException();
                        using(var body=new MemoryStream()){
                            var buffer=new byte[8192];
                            do{
                                if(chunked){
                                    remaining=Convert.ToInt32(Line(input,ref budget).Split(';')[0],16);
                                    if(remaining==0)break;
                                    if(remaining<0||remaining>Max-body.Length)throw new InvalidDataException();
                                }
                                while(remaining>0){
                                    cancel.ThrowIfCancellationRequested();
                                    int n=input.Read(buffer,0,Math.Min(remaining,buffer.Length));
                                    if(n==0){if(chunked||length!=null)throw new EndOfStreamException();break;}
                                    body.Write(buffer,0,n);remaining-=n;
                                }
                                if(chunked&&Line(input,ref budget)!="")throw new InvalidDataException();
                            }while(chunked);
                            if(length==null&&!chunked&&body.Length==Max&&input.ReadByte()!=-1)throw new InvalidDataException();
                            return Extract(new UTF8Encoding(false,true).GetString(body.ToArray()));
                        }
                    }
                }
            }
        }
        throw new InvalidDataException();
    }
    static string Line(Stream s,ref int budget){
        var b=new StringBuilder();
        while(--budget>=0){
            int c=s.ReadByte();if(c<0)throw new EndOfStreamException();
            if(c==10)return b.ToString().TrimEnd('\r');
            b.Append((char)c);
        }
        throw new InvalidDataException();
    }
    static string Plain(string s,int max){
        s=Pattern(@"\s+").Replace(WebUtility.HtmlDecode(Pattern("<[^>]*>").Replace(s," "))," ").Trim();
        if(s.Length<=max)return s;
        return s.Substring(0,Char.IsHighSurrogate(s[max-1])?max-1:max);
    }
    internal static string[] Extract(string html){
        var clean=Pattern(@"<!--.*?(?:-->|$)|<(script|style|noscript|svg|template)\b[^>]*>.*?(?:</\1\s*>|$)").Replace(html," ");
        var title=Plain(Pattern(@"<title\b[^>]*>(.*?)</title>").Match(clean).Groups[1].Value,160);
        string description="";
        var desc=Pattern(@"\b(?:name|property)\s*=\s*['""]?(?:og:)?description\b");
        var content=Pattern(@"\bcontent\s*=\s*(['""])(.*?)\1");
        foreach(Match meta in Pattern(@"<meta\b[^>]{1,4096}>").Matches(clean)){
            if(!desc.IsMatch(meta.Value))continue;
            description=Plain(content.Match(meta.Value).Groups[2].Value,400);
            if(description!="")break;
        }
        string body=Plain(Pattern(@"<head\b[^>]*>.*?</head>").Replace(clean," "),1200);
        if(title==""&&description==""&&body=="")throw new InvalidDataException();
        return new[]{title,description,body};
    }
}

