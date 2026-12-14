using System;
using System.Net;
class PublicPageTest{
 static int count; static void Check(bool b){count++;if(!b){Console.WriteLine("failed "+count);Environment.Exit(1);}}
 static void Main(){
  foreach(var u in new[]{"file:///tmp/","http://localhost/","https://127.0.0.1/","https://[::1]/","https://mail.lan/","https://user:pass@example.org/","https://example.org/?token=x","https://example.org/#access_token=abc"})Check(!PublicPage.Allowed(u));
  Check(PublicPage.Allowed("https://github.com/ldjx7/multi-agent-account-manager"));
  Check(PublicPage.Allowed("http://example.org/search?q=hello"));
  foreach(var suffix in new[]{"?%74oken=abc","?%2574oken=abc","?q=one;pwd=x","?authkey=x","?private_key=x","/%0d%0aHost","/%5cpath",":8443/"})
   Check(!PublicPage.Allowed("https://example.org"+suffix));
  foreach(var host in new[]{"2130706433","0177.0.0.1","127.1","printer.localdomain","a..com","-abc.com"})
   Check(!PublicPage.Allowed("https://"+host+"/"));
  foreach(var url in new[]{"http://page.example/","https://page.example/?q=abc","https://page.example/#abc"}){
   try{PublicPage.ReadAsync(url).GetAwaiter().GetResult();throw new Exception("Unsafe read");}
   catch(System.IO.InvalidDataException){}
  }
  foreach(var ip in new[]{"127.0.0.1","192.168.0.2","169.254.169.254","10.0.0.1","172.18.0.1","100.64.0.1","::1"})Check(!PublicPage.PublicIP(IPAddress.Parse(ip)));
  Check(PublicPage.PublicIP(IPAddress.Parse("8.8.8.8")));
  foreach(var ip in new[]{"100.127.255.255","172.31.255.255","192.0.2.1","198.18.0.1","203.0.113.7","224.0.0.1","::ffff:127.0.0.1"})Check(!PublicPage.PublicIP(IPAddress.Parse(ip)));
  Check(PublicPage.Extract("<style>hidden</style><!-- ignored --><p>"+new string('a',1300)+"</p>")[2].Length==1200);
  var text=PublicPage.Extract("<head><title>测试 &amp; 资源</title><meta content='内容' property='og:description'></head><body><script>ignore()</script><p>首页</p></body>");
  Check(text[0]=="测试 & 资源"&&text[1]=="内容"&&text[2]=="首页");
  Console.WriteLine("PASS public URL policy, IP filter, HTML text extraction");
 }
}

