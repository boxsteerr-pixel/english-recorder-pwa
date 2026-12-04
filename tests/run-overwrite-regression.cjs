const {spawnSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const loader=path.join(__dirname,'playwright-loader.cjs');
const suites=['tests/overwrite-protection.cjs','tests/footprints-regression.cjs','tests/record-pause.cjs','tests/record-failure.cjs','tests/learning-browser.cjs','tests/midnight-suite.cjs','tests/data-init-01.cjs','tests/data01-browser.cjs','tests/session-app-regression.cjs','tests/interaction-browser.cjs','tests/segments-browser.cjs','tests/service-worker-browser.cjs'];
let failed=false,log='';
for(const suite of suites){
  const heading=`\n===== ${suite} =====\n`;process.stdout.write(heading);log+=heading;
  const result=spawnSync(process.execPath,['-r',loader,suite],{cwd:process.cwd(),encoding:'utf8',timeout:180000,maxBuffer:20*1024*1024});
  const output=(result.stdout||'')+(result.stderr||'');process.stdout.write(output);log+=output;
  const summary=`RESULT ${suite}: ${result.status===0?'PASS':'FAIL '+(result.status??result.error)}\n`;process.stdout.write(summary);log+=summary;
  if(result.status!==0)failed=true;
  fs.mkdirSync(path.join('evidence','overwrite-protection'),{recursive:true});fs.writeFileSync(path.join('evidence','overwrite-protection','regression.log'),log);
}
process.exitCode=failed?1:0;
