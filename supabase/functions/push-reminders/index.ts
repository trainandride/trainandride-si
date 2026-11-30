// @ts-nocheck
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";
const VAPID_PUBLIC="BHGkUCasBnSLNXdRfHAW8GpUpNvTzp5JrX_0hM-z9FS9ZWiWa5PotpFoBhvIPgkUzalP19GV08yXdJ6vJh_t7vo";
const sb=createClient(Deno.env.get("SUPABASE_URL"),Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
const addDays=(s,n)=>{const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const wdOf=s=>(new Date(s+'T12:00:00Z').getUTCDay()+6)%7;
const lj=d=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Ljubljana'}).format(d);
const dayWord=n=>n===2?'Minila sta 2 dneva':n===3||n===4?'Minili so '+n+' dnevi':'Minilo je '+n+' dni';
function decide(data,today,sub){
  const goals=((data&&data.goals)||[]).filter(g=>g&&g.start&&g.start<=today);
  if(!goals.length)return {send:false,why:'brez ciljev'};
  let last=null;
  for(const g of goals){for(const [k,v] of Object.entries(g.log||{})){if(v&&k<=today&&(!last||k>last))last=k}}
  if(last===today)return {send:false,why:'danes ima vnos'};
  const base=last||goals.reduce((m,g)=>g.start<m?g.start:m,'9999-12-31');
  let unanswered=sub.unanswered||0;
  if(sub.last_sent_at&&last&&last>lj(new Date(sub.last_sent_at)))unanswered=0;
  let n=0;
  for(let d=addDays(base,last?1:0);d<today;d=addDays(d,1)){
    if(goals.some(g=>g.start<=d&&((+g.perWeek||0)>0||(g.planned||[]).includes(wdOf(d)))))n++;
  }
  if(n<2)return {send:false,why:'manj kot 2 načrtovana dneva',unanswered};
  if(sub.last_sent_at&&(Date.parse(today+'T12:00:00Z')-Date.parse(lj(new Date(sub.last_sent_at))+'T12:00:00Z'))/864e5<2)return {send:false,why:'pred manj kot 2 dnevoma',unanswered};
  if(unanswered>=3)return {send:false,why:'3 brez odziva',unanswered};
  const name=String((data&&data.name)||'').trim();
  return {send:true,n,unanswered,body:'Hej'+(name?', '+name:'')+'! 💚 '+dayWord(n)+' brez izvedbe tvojega cilja. Tudi minimalna različica šteje. Odpri Level up ❄️'};
}

Deno.serve(async(req)=>{
  const cfg=(await sb.rpc("push_cfg")).data;
  if(!cfg||req.headers.get("x-cron-secret")!==cfg.cron_secret)return new Response("forbidden",{status:403});
  let opt={};try{opt=await req.json()}catch(e){}
  const today=lj(new Date());
  if(!opt.force&&(today<"2026-11-30"||today>"2027-03-29"))return Response.json({skipped:"izven obdobja",today});
  webpush.setVapidDetails("mailto:app@trainandride.si",VAPID_PUBLIC,cfg.vapid_private);
  const {data:subs,error}=await sb.from("push_subs").select("*");
  if(error)return Response.json({error:error.message},{status:500});
  if(opt.test_email){
    const {data:pr}=await sb.from("profiles").select("user_id").eq("email",opt.test_email).maybeSingle();
    const res=[];
    for(const s of subs.filter(x=>pr&&x.user_id===pr.user_id)){
      try{await webpush.sendNotification({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}},JSON.stringify({title:"Level up ❄️",body:"Hej, Teja! 💚 Minila sta 2 dneva brez izvedbe tvojega cilja. Tudi minimalna različica šteje. Odpri Level up ❄️",url:"/app/"}),{TTL:3600});res.push({ok:true})}
      catch(e){res.push({ok:false,status:e.statusCode||null,msg:String(e.body||e.message).slice(0,120)})}
    }
    return Response.json({test:true,results:res});
  }
  const out=[];
  for(const s of subs){
    const {data:st}=await sb.from("app_state").select("data").eq("user_id",s.user_id).maybeSingle();
    const d=decide(st&&st.data,today,s);
    const row={sub:s.endpoint.slice(-8),send:d.send,why:d.why||null};
    if(d.unanswered!==undefined&&d.unanswered!==s.unanswered)await sb.from("push_subs").update({unanswered:d.unanswered}).eq("endpoint",s.endpoint);
    if(d.send&&!opt.dry_run){
      try{
        await webpush.sendNotification({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}},JSON.stringify({title:"Level up ❄️",body:d.body,url:"/app/"}),{TTL:43200,urgency:"normal"});
        await sb.from("push_subs").update({last_sent_at:new Date().toISOString(),unanswered:d.unanswered+1}).eq("endpoint",s.endpoint);
        row.sent=true;
      }catch(e){
        row.sent=false;row.status=e.statusCode||null;
        if(e.statusCode===404||e.statusCode===410)await sb.from("push_subs").delete().eq("endpoint",s.endpoint);
      }
    }
    out.push(row);
  }
  return Response.json({today,dry_run:!!opt.dry_run,total:subs.length,results:out});
});
