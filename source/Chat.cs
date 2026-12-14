using System;
using System.Threading;
using System.IO;
using System.Text;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed partial class GlassWindow {
    class ChatLine {
        public string role {get;set;}
        public string content {get;set;}
    }
    class ChatInput {
        public string model {get;set;}
        public ChatLine[] messages {get;set;}
    }
    class Chunk {
        public ChatChoice[] choices {get;set;}
        public object error {get;set;}
    }
    class ChatChoice {
        public ChatLine delta {get;set;}
        public string finish_reason {get;set;}
    }
    bool chatApproved;
    CancellationTokenSource chatStop;
    string chatId;
    static async System.Threading.Tasks.Task<string> ReadChat(TextReader reader,CancellationToken token,Action<string> emit){
        var json=new JavaScriptSerializer();
        var answer=new StringBuilder();
        string finish=null;
        for(int count=0;count<20000;count++){
            token.ThrowIfCancellationRequested();
            string line=await reader.ReadLineAsync();
            token.ThrowIfCancellationRequested();
            if(line==null||line.Length>131072)break;
            if(!line.StartsWith("data:",StringComparison.Ordinal))continue;
            string data=line.Substring(5).Trim();
            if(data=="[DONE]"){
                if(finish=="stop"&&!String.IsNullOrWhiteSpace(answer.ToString()))return answer.ToString();
                break;
            }
            var chunk=json.Deserialize<Chunk>(data);
            if(chunk.error!=null||chunk.choices==null)break;
            if(chunk.choices.Length==0)continue;
            var choice=chunk.choices[0];
            finish=choice.finish_reason??finish;
            string part=choice.delta==null?null:choice.delta.content;
            if(String.IsNullOrEmpty(part))continue;
            if(answer.Length+part.Length>32000)break;
            answer.Append(part);
            emit(part);
        }
        throw new InvalidDataException();
    }
    private async void ChatCommand(ExportRequest r){
        var json=new JavaScriptSerializer();
        string status="error",value="";
        if(r.url=="stop"){
            if(chatStop!=null&&r.id==chatId)chatStop.Cancel();
            return;
        }
        CancellationTokenSource stop=null;
        string reason="请求无效，请缩短内容后重试。";
        try {
            if(chatStop!=null||sessionKey==null||r.payload.Length>120000)return;
            var input=json.Deserialize<ChatInput>(r.payload);
            if(input.model!="deepseek-flash"&&input.model!="deepseek-v4-pro")return;
            var lines=input.messages;
            if(lines.Length<2||lines.Length>18||lines.Length%2!=0)return;
            for(int i=0;i<lines.Length;i++){
                if(lines[i].role!=(i==0?"system":i%2==1?"user":"assistant")||
                    String.IsNullOrWhiteSpace(lines[i].content)||lines[i].content.Length>32000)return;
            }
            chatId=r.id;
            chatStop=stop=new CancellationTokenSource();
            if(!chatApproved){
                if(MessageBox.Show(this,"将向 DeepSeek 发送当前角色提示词、最近最多 8 轮对话和本次输入。API 按用量计费，请确认没有敏感信息。本次启动后续发送不再提醒。","确认发送 · "+input.model,MessageBoxButtons.OKCancel,MessageBoxIcon.Information,MessageBoxDefaultButton.Button2)!=DialogResult.OK){
                    status="cancel";return;
                }
                chatApproved=true;
            }
            using(var req=new HttpRequestMessage(HttpMethod.Post,"https://api.deepseek.com/chat/completions")){
                req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",sessionKey);
                req.Content=new StringContent(json.Serialize(new {input.model,messages=lines,thinking=new {type="disabled"},stream=true,max_tokens=3072}),Encoding.UTF8,"application/json");
                reason="连接中断，请检查网络后重试。";
                stop.CancelAfter(180000);
                using(var resp=await deepClient.SendAsync(req,HttpCompletionOption.ResponseHeadersRead,stop.Token)){
                    if(!resp.IsSuccessStatusCode){
                        int code=(int)resp.StatusCode;
                        reason=code==401?"密钥无效，请重新设置。":code==402?"DeepSeek 余额不足。":
                            code==429?"请求过于频繁，请稍后重试。":"服务请求失败（"+code+"），请稍后重试。";
                        return;
                    }
                    reason="回复中断或超长，请缩短问题后重试。";
                    using(var stream=await resp.Content.ReadAsStreamAsync())
                    using(stop.Token.Register(()=>{try{stream.Dispose();}catch{}}))
                    using(var reader=new StreamReader(stream,Encoding.UTF8)){
                        value=await ReadChat(reader,stop.Token,part=>{
                            web.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {kind="chatDelta",id=r.id,part}));
                        });
                        status="ok";
                    }
                }
            }
        }catch(OperationCanceledException){reason="回复超时，请重试。";}
        catch(Exception){}
        finally{
            if(stop!=null){
                if(stop.IsCancellationRequested){status="cancel";value="";}
                chatStop=null;chatId=null;stop.Dispose();
            }
            try{web.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {kind="kbAck",id=r.id,status,value,reason}));}catch(Exception){}
        }
    }
}

