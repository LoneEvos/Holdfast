// node run.mjs '<jobs json>' [angle backend] [seconds]: renders in a separate headless Edge and waits for the result
import { spawn, execFileSync } from "node:child_process"; import { existsSync, readFileSync, rmSync } from "node:fs";
const [jobs, id = "a", limit = "55", scene = "scene.glsl", tile = "400", seed = "0"] = process.argv.slice(2); const angle = "d3d11";
const exe = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe","C:/Program Files/Microsoft/Edge/Application/msedge.exe","C:/Program Files/Google/Chrome/Application/chrome.exe"].find(existsSync);
rmSync(`out/_status${id}.json`,{force:true});
const p = spawn(exe,["--headless=new","--no-first-run","--use-angle="+angle,"--force_high_performance_gpu","--ignore-gpu-blocklist","--disable-gpu-watchdog","--user-data-dir="+process.cwd()+"/profile-"+id,"http://127.0.0.1:3071/?q="+encodeURIComponent(jobs)+`&id=${id}&s=${scene}&t=${tile}&k=${seed}`],{stdio:"ignore"});
const end = Date.now()+limit*1000; let s = {};
while(Date.now()<end){ await new Promise(r=>setTimeout(r,300)); try{ s = JSON.parse(readFileSync(`out/_status${id}.json`,"utf8")); }catch{} if(s.all==="done")break; if(!Object.keys(s).length&&Date.now()>end-limit*1000+12000){console.log("no answer");break;} }
console.log(JSON.stringify(s)); try{ execFileSync("taskkill",["/PID",String(p.pid),"/T","/F"],{stdio:"ignore"}); }catch{}
process.exit(0);