import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isProcessAlive, processCreatedAt } from "../lib/codex-exec.mjs";
import { updateRunRecord } from "../lib/team-runtime.mjs";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
const cli=path.join(root,"scripts/team-run.mjs"), boardCli=path.join(root,"scripts/coordination-board.mjs"), fakeCodex=path.join(root,"scripts/tests/fixtures/fake-codex/fake-codex.cjs");
function node(file,args,options={}) { return spawnSync(process.execPath,[file,...args],{cwd:root,encoding:"utf8",windowsHide:true,...options}); }
function git(cwd,...args) { const result=spawnSync("git",args,{cwd,encoding:"utf8",windowsHide:true}); assert.equal(result.status,0,result.stderr); return result.stdout.trim(); }
function initRepo(dir) { fs.mkdirSync(dir,{recursive:true}); git(dir,"init","-b","main"); git(dir,"config","user.name","AgentChef Test"); git(dir,"config","user.email","agentchef-test@example.invalid"); fs.writeFileSync(path.join(dir,"README.md"),"base\n"); git(dir,"add","README.md"); git(dir,"commit","-m","base"); }
function makeRun(temp,runId,workers,scenario="ok",extraEnv={},setupRepo=()=>{},workerFields={}) {
  const repo=path.join(temp,"repo"),state=path.join(temp,"board.json"); initRepo(repo); setupRepo(repo); assert.equal(node(boardCli,["init","--state",state,"--json"]).status,0);
  const wrapper=path.join(temp,process.platform==="win32"?"fake-codex.cmd":"fake-codex");
  if(process.platform==="win32") fs.writeFileSync(wrapper,`@echo off\r\n"${process.execPath}" "${fakeCodex}" %*\r\nexit /b %ERRORLEVEL%\r\n`);
  else { fs.writeFileSync(wrapper,`#!/bin/sh\nexec node ${JSON.stringify(fakeCodex)} "$@"\n`); fs.chmodSync(wrapper,0o755); }
  const isolatedTemp=path.join(temp,"tmp"); fs.mkdirSync(isolatedTemp);
  const capacity=path.join(temp,"kapasite.json"); fs.writeFileSync(capacity,JSON.stringify({v:1,ts:new Date().toISOString(),onerilen:8,tavan:8,neden:"test default"}));
  const env={...process.env,AGENTCHEF_TEAM_MODE:"experimental",AGENTCHEF_TEAM_CODEX_COMMAND:wrapper,FAKE_CODEX_SCENARIO:scenario,AGENTCHEF_TEAM_PANE:"off",TEMP:isolatedTemp,TMP:isolatedTemp,TMPDIR:isolatedTemp,AGENTCHEF_TEAM_RESOURCE_FILE:capacity,...extraEnv};
  const brief=path.join(temp,"brief.md"); fs.writeFileSync(brief,["Goal: complete", "Evidence: fixture", "Write scope: src/", "Boundaries: stay in scope", "Done when: collected", "Return format: JSON", "User's words: complete"].join("\n"));
  const plan=path.join(temp,"plan.json"); fs.writeFileSync(plan,JSON.stringify({workers:workers.map(taskId=>({taskId,role:"docs_author",briefFile:"brief.md",writeScope:[extraEnv.FAKE_CODEX_FILE_BY_TASK?`src/${taskId}/`:"src/"],...workerFields}))}));
  const planned=node(cli,["plan","--state",state,"--json","--repo",repo,"--plan-file",plan,"--run",runId],{env}); assert.equal(planned.status,0,planned.stderr||planned.stdout); return {repo,state,env,run:JSON.parse(planned.stdout).run};
}
function approveStart(state,run) { const dir=path.join(path.dirname(state),"approvals"); fs.mkdirSync(dir,{recursive:true}); fs.writeFileSync(path.join(dir,`${run.runId}.baslat.json`),JSON.stringify({v:2,taskId:run.runId,runId:run.runId,tur:"baslat",nonce:"test-nonce",approvedAt:new Date().toISOString(),kanal:"sohbet",ajan:"claude",session:"test",kullanildi:"",kullanan:""})); }
async function waitFinished(state,runId,count) { const until=Date.now()+60000; while(Date.now()<until) { const result=node(cli,["status","--state",state,"--json","--run",runId]); assert.equal(result.status,0,result.stderr); const run=JSON.parse(result.stdout).run; if(run.workers.filter(w=>w.status==="finished").length===count) return run; await new Promise(resolve=>setTimeout(resolve,50)); } throw new Error("workers did not finish"); }
async function startRun(state,run,env,count) { approveStart(state,run); const started=node(cli,["start","--state",state,"--json","--run",run.runId],{env}); assert.equal(started.status,0,started.stderr||started.stdout); await waitFinished(state,run.runId,count); }
test("merge rejects the unreachable skip-conflicted option",()=>{
  const result=spawnSync(process.execPath,[path.join(root,"scripts/team-run.mjs"),"merge","--run","R-test","--state","unused.json","--skip-conflicted"],{cwd:root,encoding:"utf8",windowsHide:true});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/merge does not accept --skip-conflicted/);
});
test("collect accepts a worker change whose unchanged fixture context contains secret-like text",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-diff-context-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const contextLine=`${["to","ken"].join("")}=${"z".repeat(16)}`;
  const {state,env,run}=makeRun(temp,"R-diff-context",["TASK-CONTEXT"],"fixture-context",{FAKE_CODEX_CONTEXT_LINE:contextLine},(repo)=>{ const fixture=path.join(repo,"src","change.txt"); fs.mkdirSync(path.dirname(fixture),{recursive:true}); fs.writeFileSync(fixture,`${contextLine}\nworker original neighbor\n`); git(repo,"add","src/change.txt"); git(repo,"commit","-m","add independent fixture context"); });
  await startRun(state,run,env,1);
  const result=node(cli,["collect","--state",state,"--json","--run",run.runId],{env}); assert.equal(result.status,0,result.stderr||result.stdout); assert.equal(JSON.parse(result.stdout).run.workers[0].status,"collected");
});
test("collect rejects only the worker whose added line is secret-like and continues collecting others",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-diff-reject-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const {state,env,run}=makeRun(temp,"R-diff-reject",["TASK-SECRET","TASK-SAFE"],"sensitive-output",{FAKE_CODEX_REJECT_TASK:"TASK-SECRET",FAKE_CODEX_FILE_BY_TASK:"1"});
  await startRun(state,run,env,2);
  const result=node(cli,["collect","--state",state,"--json","--run",run.runId],{env}); assert.equal(result.status,4,result.stderr||result.stdout); const workers=JSON.parse(result.stdout).run.workers;
  assert.equal(workers.find(w=>w.taskId==="TASK-SECRET").status,"rejected_content"); assert.match(workers.find(w=>w.taskId==="TASK-SECRET").failure,/src\/TASK-SECRET\/change\.txt:\d+/); assert.doesNotMatch(workers.find(w=>w.taskId==="TASK-SECRET").failure,/[x]{12}/);
  assert.equal(workers.find(w=>w.taskId==="TASK-SAFE").status,"collected");
});
test("collect truncates long evidence and records a patch without committing",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-long-evidence-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const {state,env,run}=makeRun(temp,"R-long-evidence",["TASK-LONG"],"ok",{FAKE_CODEX_EVIDENCE_CHARS:"18000"});
  await startRun(state,run,env,1);
  const result=node(cli,["collect","--state",state,"--json","--run",run.runId],{env}); assert.equal(result.status,0,result.stderr||result.stdout);
  const worker=JSON.parse(result.stdout).run.workers[0]; assert.equal(worker.status,"collected"); assert.equal(worker.commit,null); assert.ok(worker.patchHash);
  const task=JSON.parse(fs.readFileSync(state,"utf8")).tasks.find(item=>item.id==="TASK-LONG"); const evidence=task.evidence.at(-1).text;
  assert.ok(evidence.length<=2000,`board evidence is ${evidence.length} characters`); assert.match(evidence,/\[truncated: \d+ characters; full text in the worker report\]$/);
});
test("collect folds a committed-only delivery once and preserves the worker HEAD",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-collect-idem-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const {state,env,run}=makeRun(temp,"R-collect-idem",["TASK-IDEM"],"ok");
  await startRun(state,run,env,1);
  const worktree=JSON.parse(node(cli,["status","--state",state,"--json","--run",run.runId]).stdout).run.workers[0].worktree;
  git(worktree,"add","-A"); git(worktree,"commit","-m","feat(team-mode): TASK-IDEM worker delivery"); const head=git(worktree,"rev-parse","HEAD");
  const result=node(cli,["collect","--state",state,"--json","--run",run.runId],{env}); assert.equal(result.status,0,result.stderr||result.stdout);
  const collected=JSON.parse(result.stdout).run; const worker=collected.workers[0];
  assert.equal(worker.status,'collected'); assert.equal(worker.commit,null); assert.equal(git(worktree,'rev-parse','HEAD'),head);
  assert.match(fs.readFileSync(worker.patchFile,'utf8'),/worker output ok/);
  assert.ok(collected.history.some(event=>event.event==='worker_collected_existing_commit'));
  const again=node(cli,['collect','--state',state,'--json','--run',run.runId],{env}); assert.equal(again.status,0,again.stderr||again.stdout);
  assert.equal(JSON.parse(again.stdout).run.history.filter(event=>event.event==='worker_collected_existing_commit').length,1);
});
test("team execution is on by default and AGENTCHEF_TEAM_MODE=off switches it off",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-switch-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const {state,env,run}=makeRun(temp,"R-switch",["TASK-SWITCH"],"ok");
  const unset={...env}; delete unset.AGENTCHEF_TEAM_MODE;
  const doctor=node(cli,["doctor","--state",state,"--json"],{env:unset}); // doctor exits 4 when any environment check fails (no Windows Terminal in CI); only the execution check matters here
  const execution=JSON.parse(doctor.stdout).checks.find(check=>check.id==="execution"); assert.equal(execution.status,"pass");
  const status=node(cli,["status","--state",state,"--json","--run",run.runId],{env:unset}); assert.equal(status.status,0,status.stderr||status.stdout);
  const off=node(cli,["plan","--state",state,"--json","--repo",path.join(temp,"repo"),"--plan-file",path.join(temp,"plan.json"),"--run","R-switch-off"],{env:{...env,AGENTCHEF_TEAM_MODE:"off"}}); assert.equal(off.status,1,off.stderr||off.stdout);
  assert.match(off.stderr||off.stdout,/team-mode-disabled/);
  const offDoctor=node(cli,["doctor","--state",state,"--json"],{env:{...env,AGENTCHEF_TEAM_MODE:"off"}});
  assert.equal(JSON.parse(offDoctor.stdout).checks.find(check=>check.id==="execution").status,"fail");
  const no=node(cli,["doctor","--state",state,"--json"],{env:{...env,AGENTCHEF_TEAM_MODE:"no"}});
  const noCheck=JSON.parse(no.stdout).checks.find(check=>check.id==="execution"); assert.equal(noCheck.status,"fail"); assert.match(noCheck.details,/unrecognized value treated as off/);
});
test("collect folds worker commits and dirty changes into a delivery patch with a warning",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-commit-dirty-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const {state,env,run}=makeRun(temp,"R-commit-dirty",["TASK-DIRTY"],"commit-dirty"); await startRun(state,run,env,1);
  const finished=JSON.parse(fs.readFileSync(path.join(temp,'team-runs',run.runId+'.json'),'utf8'));
  const workerHead=git(finished.workers[0].worktree,'rev-parse','HEAD');
  const result=node(cli,["collect","--state",state,"--json","--run",run.runId],{env}); assert.equal(result.status,0,result.stderr||result.stdout);
  const collected=JSON.parse(result.stdout).run, worker=collected.workers[0];
  assert.equal(worker.status,'collected'); assert.equal(worker.commit,null);
  assert.match(fs.readFileSync(worker.patchFile,'utf8'),/worker output commit-dirty/);
  assert.match(fs.readFileSync(worker.patchFile,'utf8'),/dirty worker output/);
  assert.ok(worker.warnings.some(warning=>/commits.*folded.*patch/i.test(warning)));
  assert.ok(collected.history.some(event=>event.event==='worker_collected_existing_commit' && /folded.*patch/i.test(event.warning)));
  assert.equal(git(worker.worktree,'rev-parse','HEAD'),workerHead,'collect must not create a worker commit');
  assert.match(fs.readFileSync(path.join(run.worktreeRoot,'TASK-DIRTY.prompt.md'),'utf8'),/Do not commit/);
  const integrated=node(cli,['integrate','--state',state,'--json','--run',run.runId],{env}); assert.equal(integrated.status,0,integrated.stderr||integrated.stdout);
  const integration=JSON.parse(integrated.stdout).run.integrationWorktree;
  assert.match(fs.readFileSync(path.join(integration,'src/change.txt'),'utf8'),/worker output commit-dirty/);
  assert.match(fs.readFileSync(path.join(integration,'src/dirty.txt'),'utf8'),/dirty worker output/);
});

test('integration recheck tells the conductor to commit an uncommitted repair first', (t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'team-recheck-message-')); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const {repo,state,env,run}=makeRun(temp,'R-recheck-message',['TASK-REPAIR']);
  const file=path.join(temp,'team-runs',run.runId+'.json');
  fs.writeFileSync(file,JSON.stringify({...run,status:'integrated',integrationWorktree:repo,integration:{ok:false,worktree:repo,commit:run.baseCommit}}));
  fs.appendFileSync(path.join(repo,'README.md'),'repair\n');
  const result=node(cli,['integrate','--recheck','--state',state,'--json','--run',run.runId],{env});
  assert.notEqual(result.status,0); assert.match(result.stderr+result.stdout,/commit the repair first/);
});
test("start refuses changed persisted briefs after planning",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-plan-hash-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const {state,env,run}=makeRun(temp,"R-plan-hash",["TASK-HASH"]); approveStart(state,run);
  const brief=path.join(path.dirname(state),"team-runs",run.runId,"briefs","TASK-HASH.md"); fs.appendFileSync(brief,"\nchanged after plan\n");
  const result=node(cli,["start","--state",state,"--json","--run",run.runId],{env}); assert.equal(result.status,1); assert.match(result.stderr||result.stdout,/plan changed after approval; plan again/);
});
test("plan rejects brief files that resolve outside its directory",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-plan-brief-path-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const {state,env}=makeRun(temp,"R-brief-path",["TASK-PATH"]);
  const plan=path.join(temp,"plan.json"), external=path.join(path.dirname(temp),`${path.basename(temp)}-outside.md`); t.after(()=>{ if(fs.existsSync(external)) fs.unlinkSync(external); }); fs.copyFileSync(path.join(temp,"brief.md"),external);
  fs.writeFileSync(plan,JSON.stringify({workers:[{taskId:"TASK-PATH",role:"docs_author",briefFile:"../outside.md",writeScope:["src/"]}]}));
  const result=node(cli,["plan","--state",state,"--json","--repo",path.join(temp,"repo"),"--plan-file",plan,"--run","R-brief-path-2"],{env}); assert.notEqual(result.status,0); assert.match(result.stderr||result.stdout,/must stay inside the plan directory/);
});
test("doctor fails when the Codex client cannot list the catalog worker model", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-doctor-model-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const { state, env } = makeRun(temp, "R-doctor-model", ["TASK-DOC"], "ok");
  const model = JSON.parse(fs.readFileSync(path.join(root, "catalog/agents.json"), "utf8")).workerModels.codex;
  const check = (extra) => JSON.parse(node(cli, ["doctor", "--state", state, "--json"], { env: { ...env, ...extra } }).stdout).checks.find((entry) => entry.id === "codex.worker-model");
  assert.equal(check({ FAKE_CODEX_MODELS: `gpt-5.6-sol,${model}` }).status, "pass");
  const stale = check({ FAKE_CODEX_MODELS: "gpt-5.6-sol,gpt-5.6-luna" });
  assert.equal(stale.status, "fail"); assert.ok(stale.details.startsWith(`${model} is not in the model list`), stale.details); assert.match(stale.details, /model_not_found/);
});
test("doctor treats a missing prior run as informational and reports the board and the approval writer", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-doctor-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const { state, env } = makeRun(temp, "R-doctor", ["TASK-DOC"], "ok");
  const home = path.join(temp, "home"); fs.mkdirSync(path.join(home, ".beyin"), { recursive: true });
  const homeEnv = { ...env, USERPROFILE: home, HOME: home };
  const parse = (result) => Object.fromEntries(JSON.parse(result.stdout).checks.map((check) => [check.id, check]));
  let checks = parse(node(cli, ["doctor", "--state", state, "--json"], { env: homeEnv }));
  assert.equal(checks["last-run"].status, "pass");
  assert.equal(checks.board.status, "pass");
  assert.equal(checks["approval-writer"].status, "fail");
  assert.match(checks["approval-writer"].details, /dual-agent-brain/);
  const vault = path.join(temp, "vault"); fs.mkdirSync(path.join(vault, "motor", "scripts", ".state"), { recursive: true });
  fs.writeFileSync(path.join(home, ".beyin", "vault.txt"), vault);
  checks = parse(node(cli, ["doctor", "--state", state, "--json"], { env: homeEnv }));
  assert.equal(checks["approval-writer"].status, "fail");
  assert.match(checks["approval-writer"].details, /not Beyin's/);
  const beyinState = path.join(vault, "motor", "scripts", ".state", "board.json"); fs.copyFileSync(state, beyinState);
  checks = parse(node(cli, ["doctor", "--state", beyinState, "--json"], { env: homeEnv }));
  assert.equal(checks["approval-writer"].status, "pass");
  checks = parse(node(cli, ["doctor", "--state", path.join(temp, "missing.json"), "--json"], { env: homeEnv }));
  assert.equal(checks.board.status, "fail");
  assert.match(checks.board.details, /coordination-board init/);
});
test("resume continues a usage-limited run on the saved Codex thread",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-resume-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const log=path.join(temp,"resume.log");
  const {state,env,run}=makeRun(temp,"R-resume",["TASK-RES"],"usage-limit",{FAKE_CODEX_RESUME_LOG:log});
  approveStart(state,run); assert.equal(node(cli,["start","--state",state,"--json","--run",run.runId],{env}).status,0);
  const until=Date.now()+20000; let paused=null;
  while(Date.now()<until){ const r=JSON.parse(node(cli,["status","--state",state,"--json","--run",run.runId]).stdout).run; if(r.status==="paused"&&!r.supervisor?.heartbeatAt||r.status==="paused"&&r.workers[0].status==="paused_limit"){ paused=r; break; } await new Promise(res=>setTimeout(res,100)); }
  assert.ok(paused,"run did not pause on the usage limit"); assert.equal(paused.workers[0].codexThreadId,"fake-thread-limit");
  const pausedStatus=JSON.parse(node(cli,["status","--state",state,"--json","--run",run.runId]).stdout); assert.ok(Date.parse(pausedStatus.resumeAt)>Date.now(),"paused status carries resumeAt");
  const waitFlag=node(cli,["resume","--state",state,"--json","--wait","--run","R-missing"],{env}); assert.notEqual(waitFlag.status,0); assert.doesNotMatch(waitFlag.stderr||waitFlag.stdout,/does not accept --wait/);
  const notPaused=node(cli,["resume","--state",state,"--json","--run","R-missing"],{env}); assert.notEqual(notPaused.status,0);
  let resumed=null; for(let i=0;i<100&&!resumed;i++){ const r=node(cli,["resume","--state",state,"--json","--run",run.runId],{env:{...env,FAKE_CODEX_SCENARIO:"ok"}}); if(r.status===0) resumed=JSON.parse(r.stdout); else { assert.match(r.stderr||r.stdout,/supervisor is still running/); await new Promise(res=>setTimeout(res,100)); } }
  assert.ok(resumed,"resume never succeeded"); assert.deepEqual(resumed.resumed,["TASK-RES"]);
  await waitFinished(state,run.runId,1);
  assert.match(fs.readFileSync(log,"utf8"),/TASK-RES fake-thread-limit/);
  const finalRun=JSON.parse(node(cli,["status","--state",state,"--json","--run",run.runId]).stdout).run; assert.ok(finalRun.history.some(item=>item.event==="resumed"));
  const again=node(cli,["resume","--state",state,"--json","--run",run.runId],{env}); assert.notEqual(again.status,0); assert.match(again.stderr||again.stdout,/Only a paused run can be resumed/);
});
test("resume recovers a running run whose supervisor and worker died (crash, sleep or restart)",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-recover-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const log=path.join(temp,"resume.log");
  const {state,env,run}=makeRun(temp,"R-recover",["TASK-REC"],"usage-limit",{FAKE_CODEX_RESUME_LOG:log});
  approveStart(state,run); assert.equal(node(cli,["start","--state",state,"--json","--run",run.runId],{env}).status,0);
  const file=path.join(path.dirname(state),"team-runs",`${run.runId}.json`);
  const alive=(pid)=>{ if(!Number.isInteger(pid)) return false; try { process.kill(pid,0); return true; } catch { return false; } };
  const until=Date.now()+20000; let paused=null;
  while(Date.now()<until){ const r=JSON.parse(fs.readFileSync(file,"utf8")); if(r.status==="paused"&&r.workers[0].status==="paused_limit"&&!alive(r.supervisor?.pid)){ paused=r; break; } await new Promise(res=>setTimeout(res,100)); }
  assert.ok(paused,"run did not pause with its supervisor stopped");
  const crashed={...paused,status:"running",supervisor:{pid:null,createdAt:null,heartbeatAt:new Date(Date.now()-5*60_000).toISOString()},workers:[{...paused.workers[0],status:"running",pid:null,processCreatedAt:null}]};
  fs.writeFileSync(file,JSON.stringify({...crashed,supervisor:{...crashed.supervisor,heartbeatAt:new Date().toISOString()}}));
  const early=node(cli,["resume","--state",state,"--json","--run",run.runId],{env}); assert.notEqual(early.status,0); assert.match(early.stderr||early.stdout,/supervisor is still running/);
  fs.writeFileSync(file,JSON.stringify({...crashed,workers:[{...crashed.workers[0],pid:process.pid,processCreatedAt:null}]}));
  const liveWorker=node(cli,["resume","--state",state,"--json","--run",run.runId],{env}); assert.notEqual(liveWorker.status,0); assert.match(liveWorker.stderr||liveWorker.stdout,/still running without a supervisor/);
  fs.writeFileSync(file,JSON.stringify(crashed));
  const recovered=node(cli,["resume","--state",state,"--json","--run",run.runId],{env:{...env,FAKE_CODEX_SCENARIO:"ok"}});
  assert.equal(recovered.status,0,recovered.stderr||recovered.stdout); const out=JSON.parse(recovered.stdout);
  assert.equal(out.recovered,true); assert.deepEqual(out.resumed,["TASK-REC"]);
  const twice=node(cli,["resume","--state",state,"--json","--run",run.runId],{env}); assert.notEqual(twice.status,0); assert.match(twice.stderr||twice.stdout,/supervisor is still running|Only a paused run|changed while resuming/);
  await waitFinished(state,run.runId,1);
  assert.match(fs.readFileSync(log,"utf8"),/TASK-REC fake-thread-limit/);
  const finalRun=JSON.parse(node(cli,["status","--state",state,"--json","--run",run.runId]).stdout).run; assert.ok(finalRun.history.some(item=>item.event==="recovered"));
});
test("integrate --recheck is accepted and refuses anything but a failed integration",()=>{
  const missing=node(cli,["integrate","--recheck","--state","unused.json","--json","--run","R-missing"]); assert.notEqual(missing.status,0); assert.doesNotMatch(missing.stderr||missing.stdout,/does not accept --recheck/);
});
test("integrate --recheck --covers is accepted and validates its target",()=>{
  const bad=node(cli,["integrate","--recheck","--covers","TASK-X","--state","unused.json","--json","--run","R-missing"]); assert.notEqual(bad.status,0); assert.doesNotMatch(bad.stderr||bad.stdout,/does not accept --covers/);
});

test("plain output (no --json) is a human summary, never [object Object]", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-plain-")); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const state = path.join(dir, "board.json");
  fs.mkdirSync(path.join(dir, "team-runs"), { recursive: true });
  const record = { schemaVersion: 1, revision: 1, runId: "R-plain", status: "collected", repoName: "demo", baseBranch: "main", supervisor: {}, workers: [{ taskId: "TASK-1", role: "qa_lead", status: "collected", verdict: "pass" }], history: [] };
  fs.writeFileSync(path.join(dir, "team-runs", "R-plain.json"), `${JSON.stringify(record, null, 2)}\n`);
  const cli = path.join(root, "scripts/team-run.mjs");
  const status = node(cli, ["status", "--state", state, "--run", "R-plain"]);
  assert.equal(status.status, 0, status.stderr);
  assert.doesNotMatch(status.stdout, /\[object Object\]/);
  assert.match(status.stdout, /^ok$/m);
  assert.match(status.stdout, /run R-plain {2}collected {2}repo demo/);
  assert.match(status.stdout, /TASK-1 {2}qa_lead {2}collected {2}verdict pass/);
  assert.match(status.stdout, /supervisor not alive/);
  const json = node(cli, ["status", "--state", state, "--run", "R-plain", "--json"]);
  assert.equal(JSON.parse(json.stdout).run.runId, "R-plain");
  const doctor = node(cli, ["doctor", "--state", state]);
  assert.doesNotMatch(doctor.stdout, /\[object Object\]/);
});
test("an early delivery check resumes the worker's thread once to replace a literal secret before collection",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-fixup-secret-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const resumeLog=path.join(temp,"resume.log");
  const {state,env,run}=makeRun(temp,"R-fixup-secret",["TASK-FIX"],"fixup-secret",{FAKE_CODEX_RESUME_LOG:resumeLog});
  await startRun(state,run,env,1);
  assert.equal(fs.readFileSync(resumeLog,"utf8").trim(),"TASK-FIX fake-thread-fixup");
  const result=node(cli,["collect","--state",state,"--json","--run",run.runId],{env}); assert.equal(result.status,0,result.stderr||result.stdout);
  const worker=JSON.parse(result.stdout).run.workers[0];
  assert.equal(worker.status,"collected"); assert.equal(worker.fixupTurns,1);
  assert.equal(worker.usage.input_tokens,22,"both turns are counted"); assert.equal(worker.codexThreadId,"fake-thread-fixup");
});
test("an empty write worktree gets one fix-up turn; a worker still empty keeps its usage and thread id when it fails",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-fixup-empty-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const fixed=makeRun(temp,"R-fixup-empty",["TASK-EMPTY"],"fixup-empty");
  await startRun(fixed.state,fixed.run,fixed.env,1);
  const collected=node(cli,["collect","--state",fixed.state,"--json","--run",fixed.run.runId],{env:fixed.env}); assert.equal(collected.status,0,collected.stderr||collected.stdout);
  assert.equal(JSON.parse(collected.stdout).run.workers[0].status,"collected");
  const temp2=fs.mkdtempSync(path.join(os.tmpdir(),"team-still-empty-")); t.after(()=>fs.rmSync(temp2,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const empty=makeRun(temp2,"R-still-empty",["TASK-NONE"],"always-empty");
  await startRun(empty.state,empty.run,empty.env,1);
  const result=node(cli,["collect","--state",empty.state,"--json","--run",empty.run.runId],{env:empty.env});
  const worker=JSON.parse(result.stdout).run.workers[0];
  assert.equal(worker.status,"failed"); assert.match(worker.failure,/no Git changes/); assert.equal(worker.fixupTurns,1);
  assert.equal(worker.usage.input_tokens,22); assert.equal(worker.codexThreadId,"fake-thread-fixup");
});

const cleanup=(dir)=>()=>{ try { fs.rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:250}); } catch { /* Windows may hold the temp dir briefly */ } };
async function waitStatus(state,runId,predicate,ms=20000){ const until=Date.now()+ms; while(Date.now()<until){ const r=JSON.parse(node(cli,["status","--state",state,"--json","--run",runId]).stdout).run; if(predicate(r)) return r; await new Promise(res=>setTimeout(res,100)); } throw new Error("status never matched"); }
test("a fix-up turn that still adds a secret gets no second turn and is rejected at collection",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-fixup-still-")); t.after(cleanup(temp));
  const log=path.join(temp,"resume.log");
  const {state,env,run}=makeRun(temp,"R-fixup-still",["TASK-STILL"],"fixup-still-secret",{FAKE_CODEX_RESUME_LOG:log});
  await startRun(state,run,env,1);
  assert.equal(fs.readFileSync(log,"utf8").trim().split("\n").length,1,"exactly one fix-up turn");
  const result=node(cli,["collect","--state",state,"--json","--run",run.runId],{env}); const worker=JSON.parse(result.stdout).run.workers[0];
  assert.equal(worker.status,"rejected_content"); assert.equal(worker.fixupTurns,1); assert.doesNotMatch(worker.failure,/q{12}/);
});
test("a pass handoff that claims no change is collected as a report without a fix-up turn",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-noop-")); t.after(cleanup(temp));
  const log=path.join(temp,"resume.log");
  const {state,env,run}=makeRun(temp,"R-noop",["TASK-NOOP"],"noop-pass",{FAKE_CODEX_RESUME_LOG:log});
  await startRun(state,run,env,1);
  assert.equal(fs.existsSync(log),false,"no resumed turn");
  const result=node(cli,["collect","--state",state,"--json","--run",run.runId],{env}); assert.equal(result.status,0,result.stderr||result.stdout);
  const worker=JSON.parse(result.stdout).run.workers[0]; assert.equal(worker.status,"collected"); assert.equal(worker.fixupTurns,undefined);
});
test("a usage limit during the fix-up turn pauses the worker, and resume sends the fix-up prompt",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-fixup-limit-")); t.after(cleanup(temp));
  const stateDir=path.join(temp,"fake-state"); fs.mkdirSync(stateDir); const prompts=path.join(temp,"prompts.log");
  const {state,env,run}=makeRun(temp,"R-fixup-limit",["TASK-LIM"],"fixup-limit",{FAKE_CODEX_STATE_DIR:stateDir,FAKE_CODEX_PROMPT_LOG:prompts});
  approveStart(state,run); assert.equal(node(cli,["start","--state",state,"--json","--run",run.runId],{env}).status,0);
  const paused=await waitStatus(state,run.runId,(r)=>r.workers[0].status==="paused_limit");
  assert.equal(paused.workers[0].pendingFixup.kind,"empty"); assert.equal(paused.workers[0].codexThreadId,"fake-thread-edge");
  let resumed=null; for(let i=0;i<100&&!resumed;i++){ const r=node(cli,["resume","--state",state,"--json","--run",run.runId],{env}); if(r.status===0) resumed=r; else await new Promise(res=>setTimeout(res,100)); }
  assert.ok(resumed,"resume never succeeded");
  await waitFinished(state,run.runId,1);
  assert.deepEqual(fs.readFileSync(prompts,"utf8").trim().split("\n"),["fixup","fixup"]);
  const done=JSON.parse(node(cli,["status","--state",state,"--json","--run",run.runId]).stdout).run.workers[0];
  assert.equal(done.fixupTurns,1); assert.ok(!done.pendingFixup);
});
test("an abort during the fix-up turn settles the worker as aborted",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-fixup-abort-")); t.after(cleanup(temp));
  const {state,env,run}=makeRun(temp,"R-fixup-abort",["TASK-ABT"],"fixup-slow");
  approveStart(state,run); assert.equal(node(cli,["start","--state",state,"--json","--run",run.runId],{env}).status,0);
  await waitStatus(state,run.runId,(r)=>r.history.some((item)=>item.event==="worker_fixup_turn"));
  assert.equal(node(cli,["abort","--state",state,"--json","--run",run.runId,"--reason","test abort during fix-up"],{env}).status,0);
  const aborted=await waitStatus(state,run.runId,(r)=>r.workers[0].status==="aborted",40000);
  assert.equal(aborted.workers[0].fixupTurns,1);
});
test("budget ceiling: warn mode records it and finishes, enforce mode stops the worker with budget_exceeded (H10)",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-budget-")); t.after(()=>{ try { fs.rmSync(temp,{recursive:true,force:true,maxRetries:10,retryDelay:300}); } catch { /* a supervisor may still release its handles */ } });
  const warn=makeRun(path.join(temp,"w"),"R-budget-warn",["TASK-B"],"ok",{AGENTCHEF_TEAM_WORKER_INPUT_TOKENS:"5"}); 
  await startRun(warn.state,warn.run,warn.env,1);
  const warned=JSON.parse(node(cli,["collect","--state",warn.state,"--json","--run",warn.run.runId],{env:warn.env}).stdout).run;
  assert.equal(warned.workers[0].status,"collected"); assert.deepEqual(warned.workers[0].budgetExceeded,["input_tokens"]);
  assert.ok(warned.history.some((h)=>h.event==="worker_budget_warning"));
  const hard=makeRun(path.join(temp,"h"),"R-budget-hard",["TASK-B"],"ok",{AGENTCHEF_TEAM_WORKER_INPUT_TOKENS:"5",AGENTCHEF_TEAM_BUDGET_MODE:"enforce"});
  approveStart(hard.state,hard.run); assert.equal(node(cli,["start","--state",hard.state,"--json","--run",hard.run.runId],{env:hard.env}).status,0);
  let stopped; for(const until=Date.now()+15000;Date.now()<until;){ stopped=JSON.parse(node(cli,["status","--state",hard.state,"--json","--run",hard.run.runId]).stdout).run; if(stopped.workers[0].status==="failed") break; await new Promise((r)=>setTimeout(r,100)); }
  const stoppedUnused=JSON.parse(node(cli,["status","--state",hard.state,"--json","--run",hard.run.runId]).stdout).run;
  assert.equal(stopped.workers[0].status,"failed"); assert.equal(stopped.workers[0].failure,"budget_exceeded");
  assert.ok(stopped.history.some((h)=>h.event==="worker_budget_exceeded"));
});
test("status reports per-worker tokens and cache hit rate; --wait-change returns on a state change or times out; collect --summary is one line per worker (H12-H14)",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-status-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const {state,env,run}=makeRun(temp,"R-status-usage",["TASK-S"],"ok");
  const idle=JSON.parse(node(cli,["status","--state",state,"--json","--run",run.runId,"--wait-change","--watch-seconds","1"]).stdout);
  assert.equal(idle.changed,false,"no change inside the window");
  await startRun(state,run,env,1);
  const status=JSON.parse(node(cli,["status","--state",state,"--json","--run",run.runId]).stdout);
  assert.equal(status.usage.workers[0].inputTokens,11); assert.equal(status.usage.workers[0].cacheHitRate,Math.round(3/11*1000)/1000);
  assert.equal(status.usage.workers[0].costUsd,null,"cost stays null while prices are unverified");
  const summary=node(cli,["collect","--state",state,"--json","--run",run.runId,"--summary"],{env});
  assert.equal(summary.status,0,summary.stderr||summary.stdout);
  const body=JSON.parse(summary.stdout); assert.equal(body.summary.length,1); assert.match(body.summary[0].line,/^TASK-S {2}docs_author {2}collected/); assert.equal(body.run,undefined);
});
test("plan refuses a brief that references a file missing from the worktree, and warns on a Done when without a command (G13, H15)",(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-lint-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const repo=path.join(temp,"repo"),state=path.join(temp,"board.json"); initRepo(repo); assert.equal(node(boardCli,["init","--state",state,"--json"]).status,0);
  const capacity=path.join(temp,"kapasite.json"); fs.writeFileSync(capacity,JSON.stringify({v:1,ts:new Date().toISOString(),onerilen:8,tavan:8,neden:"test"}));
  const isolated=path.join(temp,"tmp"); fs.mkdirSync(isolated); const env={...process.env,AGENTCHEF_TEAM_MODE:"experimental",AGENTCHEF_TEAM_PANE:"off",TEMP:isolated,TMP:isolated,TMPDIR:isolated,AGENTCHEF_TEAM_RESOURCE_FILE:capacity};
  const write=(name,evidence,done)=>{ fs.writeFileSync(path.join(temp,name),["Goal: g",`Evidence: ${evidence}`,"Write scope: src/","Boundaries: b",`Done when: ${done}`,"Return format: JSON","User's words: u"].join("\n")); fs.writeFileSync(path.join(temp,"plan.json"),JSON.stringify({workers:[{taskId:"TASK-L",role:"docs_author",briefFile:name,writeScope:["src/"]}]})); };
  write("missing.md","see docs/missing-plan.md","`npm test` -> exit 0");
  const refused=node(cli,["plan","--state",state,"--json","--repo",repo,"--plan-file",path.join(temp,"plan.json"),"--run","R-lint-a"],{env});
  assert.notEqual(refused.status,0); assert.match(refused.stderr+refused.stdout,/Referenced files are missing in the worktree: docs\/missing-plan\.md/);
  write("ok.md","see README.md","tests pass");
  const planned=node(cli,["plan","--state",state,"--json","--repo",repo,"--plan-file",path.join(temp,"plan.json"),"--run","R-lint-b"],{env});
  assert.equal(planned.status,0,planned.stderr||planned.stdout); assert.match(JSON.parse(planned.stdout).briefWarnings[0],/Done when must name at least one command/);
});

test("abort stops a worker that is still running in a paused run",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-paused-abort-")); t.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
  const {state,env,run}=makeRun(temp,"R-paused-abort",["TASK-LIMIT","TASK-SLOW"],"ok",{FAKE_CODEX_FILE_BY_TASK:"1",FAKE_CODEX_SCENARIO_BY_TASK:JSON.stringify({"TASK-LIMIT":"usage-limit","TASK-SLOW":"slow"})});
  approveStart(state,run); assert.equal(node(cli,["start","--state",state,"--json","--run",run.runId],{env}).status,0);
  const read=()=>JSON.parse(node(cli,["status","--state",state,"--json","--run",run.runId]).stdout).run;
  const waitFor=async(check,ms)=>{ const until=Date.now()+ms; for(;;){ const current=read(); if(check(current)) return current; if(Date.now()>until) return null; await new Promise(res=>setTimeout(res,100)); } };
  const paused=await waitFor(r=>r.status==="paused",20000); assert.ok(paused,"run did not pause");
  assert.equal(paused.workers.find(w=>w.taskId==="TASK-SLOW").status,"running","the other worker keeps running");
  assert.equal(node(cli,["abort","--state",state,"--json","--run",run.runId,"--reason","test abort while paused"],{env}).status,0);
  assert.ok(await waitFor(r=>r.status==="aborted"&&r.workers.every(w=>w.status!=="running"),12000),"abort was not applied while paused");
});
for (const [scenario,label] of [["fixup-fail-clean","keeps the first result and its handoff when it changed nothing"],["fixup-fail-nohandoff","keeps no handoff of its own when the first turn left none"],["fixup-fail","fails the worker and keeps the worktree when it changed files"]]) test(`R4: a failed fix-up turn ${label}`,async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),`team-${scenario}-`)); t.after(cleanup(temp));
  const {state,env,run}=makeRun(temp,`R-${scenario}`,["TASK-FF"],scenario);
  approveStart(state,run); assert.equal(node(cli,["start","--state",state,"--json","--run",run.runId],{env}).status,0);
  const done=(await waitStatus(state,run.runId,(r)=>["finished","failed"].includes(r.workers[0].status))).workers[0];
  const result=path.join(run.worktreeRoot,"TASK-FF.final.json");
  assert.equal(done.fixupTurns,1);
  if(scenario==="fixup-fail") {
    assert.equal(done.status,"failed"); assert.match(done.failure,/after changing the worktree/);
    assert.equal(fs.readFileSync(path.join(done.worktree,"src","change.txt"),"utf8"),"worker output after fix-up\n");
    return;
  }
  assert.equal(done.status,"finished",done.failure); assert.equal(done.failure,null);
  if(scenario==="fixup-fail-clean") assert.equal(JSON.parse(fs.readFileSync(result,"utf8")).outcome,"first turn");
  else assert.equal(fs.existsSync(result),false,"the failed turn's handoff is not kept");
});
for (const [tier,key] of [["strong","model"],["cheap","effort"]]) test(`T4: the fix-up turn keeps the first turn's ${key} and retries a transient failure (${tier} tier)`,async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),`team-fixup-${tier}-`)); t.after(cleanup(temp));
  const stateDir=path.join(temp,"fake-state"); fs.mkdirSync(stateDir); const log=path.join(temp,"args.log");
  const {state,env,run}=makeRun(temp,`R-fixup-${tier}`,["TASK-FT"],"fixup-transient",{FAKE_CODEX_STATE_DIR:stateDir,FAKE_CODEX_ARGS_LOG:log},()=>{},{tier});
  approveStart(state,run); assert.equal(node(cli,["start","--state",state,"--json","--run",run.runId],{env}).status,0);
  const done=await waitStatus(state,run.runId,(r)=>["finished","failed"].includes(r.workers[0].status));
  assert.equal(done.workers[0].status,"finished",done.workers[0].failure);
  const turns=fs.readFileSync(log,"utf8").trim().split("\n").map((line)=>JSON.parse(line));
  assert.deepEqual(turns.map((turn)=>turn.resumed),[false,true,true]);
  assert.deepEqual(turns.map((turn)=>turn[key]),Array(3).fill(turns[0][key]));
  const collected=node(cli,["collect","--state",state,"--json","--run",run.runId],{env}); assert.equal(collected.status,0,collected.stderr||collected.stdout);
});

for (const [scenario,turn,event] of [["fixup-slow","fix-up","worker_fixup_turn"],["transient-slow","retried",null]]) test(`R5: the run record names the live process of a ${turn} turn`,async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),`team-pid-${scenario}-`)); t.after(cleanup(temp));
  const stateDir=path.join(temp,"fake-state"); fs.mkdirSync(stateDir);
  const {state,env,run}=makeRun(temp,`R-pid-${scenario}`,["TASK-PID"],scenario,{FAKE_CODEX_STATE_DIR:stateDir});
  approveStart(state,run); assert.equal(node(cli,["start","--state",state,"--json","--run",run.runId],{env}).status,0);
  const second=(r)=>event?r.history.some((item)=>item.event===event):fs.existsSync(path.join(stateDir,"lost"));
  try {
    const current=await waitStatus(state,run.runId,(r)=>second(r)&&isProcessAlive(r.workers[0].pid));
    const worker=current.workers[0];
    assert.equal(worker.status,"running"); assert.equal(worker.processCreatedAt,processCreatedAt(worker.pid)); assert.equal(worker.cmdShim,process.platform==="win32");
  } finally {
    assert.equal(node(cli,["abort","--state",state,"--json","--run",run.runId,"--reason","end of pid test"],{env}).status,0);
    await waitStatus(state,run.runId,(r)=>r.workers[0].status==="aborted",40000);
  }
});

test("R2: repeated supervisor tick failures fail the run and release the running worker's card",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-tick-fail-")); t.after(cleanup(temp));
  const {state,env,run}=makeRun(temp,"R-tick-fail",["TASK-TICK"],"slow");
  approveStart(state,run); assert.equal(node(cli,["start","--state",state,"--json","--run",run.runId],{env}).status,0);
  await waitStatus(state,run.runId,(r)=>r.workers[0].status==="running");
  // A second card on the same scope makes every lease renewal, and so every tick, fail.
  const board=JSON.parse(fs.readFileSync(state,"utf8")); board.tasks.push({...board.tasks[0],id:"TASK-OTHER",owner:null}); fs.writeFileSync(state,JSON.stringify(board));
  updateRunRecord(path.join(temp,"team-runs",`${run.runId}.json`),(current)=>({...current,workers:current.workers.map((w)=>({...w,leaseRenewedAt:"2000-01-01T00:00:00.000Z"}))}));
  const failed=await waitStatus(state,run.runId,(r)=>r.status==="failed",40000);
  assert.equal(failed.workers[0].status,"failed"); assert.match(failed.failure,/TASK-OTHER/);
  const card=()=>JSON.parse(fs.readFileSync(state,"utf8")).tasks.find((task)=>task.id==="TASK-TICK").status;
  const until=Date.now()+5000; while(card()!=="cancelled"&&Date.now()<until) await new Promise((res)=>setTimeout(res,100));
  assert.equal(card(),"cancelled");
});

test("R8: abort records a live worker it could not stop",async(t)=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"team-unstoppable-")); t.after(cleanup(temp));
  const {state,env,run}=makeRun(temp,"R-unstoppable",["TASK-STUCK"]);
  // A live process of this test with no recorded start time: unproven, so abort must leave it alone and say so.
  const sleeper=spawn(process.execPath,["-e","setTimeout(()=>{},60000)"],{stdio:"ignore",windowsHide:true}); t.after(()=>sleeper.kill());
  updateRunRecord(path.join(temp,"team-runs",`${run.runId}.json`),(current)=>({...current,workers:current.workers.map((w)=>({...w,status:"running",pid:sleeper.pid,processCreatedAt:null}))}));
  const aborted=node(cli,["abort","--state",state,"--json","--run",run.runId,"--reason","unstoppable"],{env}); assert.equal(aborted.status,0,aborted.stderr||aborted.stdout);
  const record=JSON.parse(node(cli,["status","--state",state,"--json","--run",run.runId]).stdout).run;
  assert.ok(record.history.some((item)=>item.event==="worker could not be stopped"&&item.taskId==="TASK-STUCK"));
  assert.equal(isProcessAlive(sleeper.pid),true);
  // It may still write, so its scope stays taken until the worker is gone and the run is aborted again.
  const card=()=>JSON.parse(fs.readFileSync(state,"utf8")).tasks.find((task)=>task.id==="TASK-STUCK").status;
  assert.notEqual(card(),"cancelled");
  const ended=new Promise((res)=>sleeper.once("exit",res)); sleeper.kill(); await ended;
  const again=node(cli,["abort","--state",state,"--json","--run",run.runId,"--reason","worker is gone"],{env}); assert.equal(again.status,0,again.stderr||again.stdout);
  assert.equal(card(),"cancelled");
});
