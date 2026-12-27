(function(){
  'use strict';
  const E=window.LR2021,results=[];
  function assert(ok,message){if(!ok)throw Error(message);}
  function close(a,b,t=1e-9){assert(Math.abs(a-b)<t,a+' != '+b);}
  function test(name,fn){try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.message});}}
  const calc=c=>E.calculate(c);
  test('Golden: SF7 / 125 kHz / 16 B / CR4/5, explicit + CRC',()=>{const r=calc({payload:16});assert(r.valid,'valid');close(r.toa,.051448);close(r.symbolTime,.001024);close(r.nominalBitrate,5468.75);assert(r.dataSymbols===38,'38 data symbols');});
  test('Golden: default 32 B packet, shared initial block',()=>{const r=calc({});close(r.toa,.071928);close(r.preambleTime,.012536);assert(r.dataSymbols===58,'58 data symbols');});
  test('Golden: SF12 / BW125 / 16 B, recommended LDRO',()=>{const r=calc({sf:12,payload:16});assert(r.ldro,'LDRO');assert(r.dataSymbols===28,'28 symbols');close(r.toa,1.318904);close(r.nominalBitrate,244.140625);});
  test('Golden: native SF5 / 1 MHz / 32 B',()=>{const r=calc({sf:5,bandwidth:1e6,preamble:12});close(r.toa,.003079);close(r.nominalBitrate,125000);assert(r.segments.some(s=>s.name==='Fine sync'),'fine sync included');});
  test('Golden: native SF6 / 1 MHz / 32 B',()=>{const r=calc({sf:6,bandwidth:1e6,preamble:12});close(r.toa,.005519);});
  test('Golden: LI 4/6 explicit, 16 B',()=>{const r=calc({cr:6,payload:16});assert(r.dataSymbols===39,'39 symbols');close(r.toa,.052472);});
  test('Golden: LI 4/6 implicit, 8 B, no CRC',()=>{const r=calc({cr:6,payload:8,header:'implicit',crc:false});assert(r.dataSymbols===16,'initial 40 coded bits + remaining 56 bits -> 16 symbols');close(r.toa,.02892);});
  test('CR8/CR9 use documented FEC ratios plus eight explicit-header input bits',()=>{const r8=calc({cr:8}),r9=calc({cr:9});close(r8.nominalBitrate,7*125000/128*4/6);close(r9.nominalBitrate,7*125000/128/2);close(r8.toa,.082168);close(r9.toa,.102648);assert(r8.dataSymbols===68&&r9.dataSymbols===88,'corrected default Nsymbols');assert(r8.convolutionalOverheadBits===8&&r9.convolutionalOverheadBits===8,'pre-FEC overhead');assert(r8.airtimeEstimated&&r9.airtimeEstimated,'model qualifications retained');assert(r8.warnings.some(w=>w.includes('RF measurements')),'empirical basis visible');});
  test('Shared Gen4 examples: all six symbol counts and airtimes including chip correction',()=>{const vectors=[
    {sf:7,payload:8,cr:8,n:27,nominalMs:40.192,driverMs:41},
    {sf:7,payload:20,cr:8,n:48,nominalMs:61.696,driverMs:62},
    {sf:7,payload:20,cr:9,n:61,nominalMs:75.008,driverMs:75},
    {sf:7,payload:40,cr:9,n:107,nominalMs:122.112,driverMs:123},
    {sf:9,payload:9,cr:8,n:23,nominalMs:144.384,driverMs:145},
    {sf:9,payload:12,cr:9,n:33,nominalMs:185.344,driverMs:186}
  ];for(const v of vectors){const r=calc({sf:v.sf,payload:v.payload,cr:v.cr,ldro:'off'});assert(r.valid,'valid example');assert(r.dataSymbols===v.n,'Nsymbols for SF'+v.sf+' / '+v.payload+'B / CR'+v.cr);close((r.toa+r.chipTime)*1000,v.nominalMs,1e-8);close(r.toa*1000,v.nominalMs-.008,1e-8);assert(r.driverMs===v.driverMs,'driver millisecond rounding');close(r.segments.at(-1).end,r.toa);close(r.payloadBitrate*r.toa,8*v.payload);close(r.minInterval,r.toa*100);}});
  test('Convolutional overhead crosses rounding boundaries by one, two, or three symbols',()=>{for(const v of [{sf:7,payload:8,cr:8,li:6,extra:1},{sf:7,payload:20,cr:8,li:6,extra:2},{sf:7,payload:20,cr:9,li:7,extra:2},{sf:7,payload:40,cr:9,li:7,extra:3},{sf:9,payload:9,cr:8,li:6,extra:1},{sf:9,payload:12,cr:9,li:7,extra:1}]){const convolutional=calc({sf:v.sf,payload:v.payload,cr:v.cr,ldro:'off'}),plain=calc({sf:v.sf,payload:v.payload,cr:v.li,ldro:'off'});assert(convolutional.dataSymbols-plain.dataSymbols===v.extra,'variable symbol overhead');close(convolutional.toa-plain.toa,v.extra*convolutional.symbolTime);}});
  test('CR1–CR7 keep their previous symbol counts',()=>{const expected=[58,68,78,88,57,67,86];for(let cr=1;cr<=7;cr++){const r=calc({cr});assert(r.dataSymbols===expected[cr-1],'legacy CR'+cr);assert(r.convolutionalOverheadBits===0&&!r.airtimeEstimated,'no Gen4 correction for CR'+cr);}});
  test('Eight bits are added after non-negative header allocation, including extrapolated short packets',()=>{const r=calc({sf:12,payload:1,crc:false,cr:9});assert(r.headerPayloadBits===16,'original header allocation');assert(r.codedPayloadBits===16,'clamp zero then add eight then encode at 1/2');assert(r.dataSymbols===10,'overhead survives header clamp');assert(r.airtimeEstimated,'short-packet extrapolation remains qualified');});
  // LR2021 bench specification, sections 9 and 10. Times are in milliseconds.
  // Columns: SF, BW (Hz), bytes, CR register, header, model, RF measurement.
  const measuredPackets = [
    [7, 125000,  8, 6, 'explicit', 39.160, 39.144],
    [7, 125000,  8, 8, 'explicit', 40.184, 40.140],
    [7, 125000, 20, 6, 'explicit', 59.640, 59.645],
    [7, 125000, 20, 8, 'explicit', 61.688, 61.776],
    [7, 125000, 20, 7, 'explicit', 72.952, 72.928],
    [7, 125000, 20, 9, 'explicit', 75.000, 74.896],
    [7, 125000, 40, 7, 'explicit', 119.032, 119.100],
    [7, 125000, 40, 9, 'explicit', 122.104, 122.128],
    [9, 125000,  9, 6, 'explicit', 140.280, 140.368],
    [9, 125000,  9, 8, 'explicit', 144.376, 144.548],
    [9, 125000, 12, 7, 'explicit', 181.240, 181.408],
    [9, 125000, 12, 9, 'explicit', 185.336, 185.588],
    [8, 125000, 23, 9, 'implicit', 135.672, 135.872],
    [8, 125000, 23, 9, 'explicit', 147.960, 147.960],
    [8, 125000, 15, 9, 'explicit', 115.192, 115.192],
    [10, 250000, 23, 9, 'implicit', 230.396, 230.396],
    [10, 250000, 23, 9, 'explicit', 246.780, 246.780],
    [10, 250000, 15, 9, 'explicit', 197.628, 197.628],
    [9, 83340, 23, 9, 'implicit', 370.134, 370.134],
    [9, 83340, 23, 9, 'explicit', 400.852, 400.852],
    [9, 83340, 15, 9, 'explicit', 314.843, 314.843]
  ];
  for (const [sf, bandwidth, payload, cr, header, predictedMs, measuredMs] of measuredPackets) {
    test(`RF vector: SF${sf}, BW${bandwidth}, ${payload} B, CR${cr}, ${header}`, () => {
      const packet = {sf, bandwidth, payload, cr, header, preamble:8, crc:true, ldro:'off'};
      const timing = E.calculateAirtime(packet), result = calc(packet);
      close(timing.toaMs, predictedMs, 0.0005); // Model values supplied to the nearest µs.
      close(timing.toaMs, measuredMs, 500 * timing.symbolTime); // Same nearest symbol on the bench.
      close(result.segments.at(-1).end, timing.toa);
      close(result.payloadBitrate, 8 * payload / timing.toa);
      assert(result.airtimeEstimated === (cr >= 8), 'estimate marker');
    });
  }

  test('Implicit CR9 overhead can move a packet across the short-packet threshold', () => {
    // SF9: threshold 49 coded bits. PL2 is 48 after FEC, PL3 is 64.
    const packet = {sf:9, cr:9, crc:false, header:'implicit', ldro:'off'};
    const short = E.calculateAirtime({...packet, payload:2});
    const longer = E.calculateAirtime({...packet, payload:3});
    assert(short.codedPayloadBits === 48 && short.dataSymbols === 7, 'short branch');
    assert(longer.codedPayloadBits === 64 && longer.dataSymbols === 9, 'long branch');
    const cr8 = E.calculateAirtime({...packet, cr:8, payload:3});
    assert(cr8.codedPayloadBits === 48 && cr8.dataSymbols === 7, 'CR8 uses D=6 and eight overhead bits');
    assert(!E.calculateAirtime({...packet, cr:0}).valid, 'invalid coding rejected');
  });
  test('Normal 4/5 SF10 BW250 PL23 bench discrepancy stays documented', () => {
    const packet = {sf:10, bandwidth:250000, cr:1, payload:23, preamble:8, crc:true, ldro:'off'};
    const explicit = E.calculateAirtime({...packet, header:'explicit'});
    close(explicit.toaMs, 185.340);
    close(205.820 - explicit.toaMs, 5 * explicit.symbolTime * 1000);
    close(E.calculateAirtime({...packet, header:'implicit'}).toaMs, 185.340);
  });
  test('SF11/LDRO experiment predictions are extrapolated with the correct capacity',()=>{for(const v of [{cr:6,n:19,ms:512},{cr:8,n:20,ms:528.384},{cr:7,n:23,ms:577.536},{cr:9,n:24,ms:593.920}]){const r=calc({sf:11,payload:8,cr:v.cr,ldro:'on'});assert(r.bitsPerSymbol===9&&r.dataSymbols===v.n,'LDRO Nsymbols');close((r.toa+r.chipTime)*1000,v.ms,1e-8);if(v.cr>=8)assert(r.airtimeEstimated,'prediction is not RF validation');}});
  test('812.5 kHz uses actual 812500 Hz and BW register 0x0F',()=>{const r=calc({sf:5,bandwidth:812500,preamble:12});close(r.symbolTime,32/812500);close(r.nominalBitrate,101562.5);assert(r.bw.code===15,'BW code');});
  test('LDRO follows LR20xx policy including SX128x-compatible BWs',()=>{assert(calc({sf:12,bandwidth:812500}).ldro,'SF12 BW812.5 ON');assert(calc({sf:11,bandwidth:406250}).ldro,'SF11 BW406.25 ON');assert(!calc({sf:11,bandwidth:250000}).ldro,'SF11 BW250 OFF');assert(calc({sf:12,bandwidth:250000}).ldro,'SF12 BW250 ON');assert(!calc({sf:12,bandwidth:500000}).ldro,'SF12 BW500 OFF');assert(!calc({sf:10,bandwidth:31250}).ldro,'SF10 follows published recommendation, not generic 16ms heuristic');});
  test('Manual LDRO changes payload capacity and warns',()=>{const r=calc({ldro:'on'});assert(r.ldro&&r.bitsPerSymbol===5,'capacity');assert(r.warnings.some(w=>w.includes('Manual LDRO')),'warning');});
  test('Sensitivity table anchors and boost adjustments',()=>{close(calc({sf:12}).sensitivity,-141.5);close(calc({sf:7}).sensitivity,-127.5);close(calc({sf:5,bandwidth:1e6}).sensitivity,-112.5);close(calc({boost:false}).sensitivity,-126.5);close(calc({frequency:2450,txPower:12,sf:5,bandwidth:1e6}).sensitivity,-110);close(calc({frequency:2450,txPower:12,sf:5,bandwidth:1e6,boost:false}).sensitivity,-109.5);});
  test('Sensitivity interpolation and baseline are labeled',()=>{const r=calc({bandwidth:41670,cr:9});assert(r.reference.method==='interpolated','interpolation');assert(r.sensitivityBasis==='CR4/5 baseline','baseline');close(calc({cr:1}).sensitivity,calc({cr:9}).sensitivity);});
  test('HF 203.125 kHz uses published row and power limits include half steps',()=>{const r=calc({frequency:2450,bandwidth:203125,txPower:-19.5});assert(r.valid,'HF lower limit');assert(r.reference.method==='table','published HF row');close(r.sensitivity,-123);assert(calc({txPower:-9.5}).valid,'LF lower limit');assert(!calc({txPower:-10}).valid,'LF below minimum');assert(!calc({frequency:2450,txPower:-20}).valid,'HF below minimum');});
  test('Measured sensitivity overrides reference and recomputes link results',()=>{const r=calc({sensitivityMode:'custom',customSensitivity:-130,txPower:20,txGain:3,txLoss:1,rxGain:2,rxLoss:1,pathLoss:140,fadeMargin:10});close(r.sensitivity,-130);close(r.eirp,22);close(r.radioBudget,150);close(r.maxPathLoss,153);close(r.designPathLoss,143);close(r.rxPower,-117);close(r.margin,13);close(r.designMargin,3);});
  test('Long interleaver + CRC max253, legacy/CRC-off max255',()=>{assert(!calc({cr:6,payload:254}).valid,'254 rejected LI CRC');assert(calc({cr:6,payload:253}).valid,'253 accepted');assert(calc({cr:9,payload:255,crc:false}).valid,'255 LI no CRC');assert(calc({cr:1,payload:255}).valid,'255 short');});
  test('Invalid input never yields valid results',()=>{for(const bad of [{sf:4},{sf:7.5},{payload:0},{payload:-1},{payload:256},{payload:NaN},{bandwidth:800000},{cr:0},{cr:10},{frequency:1000},{frequency:1499},{frequency:2501},{frequency:433,bandwidth:812500},{frequency:2450,txPower:14},{txPower:14.2},{crc:'true'},{interval:0},{dutyLimit:0},{pathLoss:-1}])assert(!calc(bad).valid,JSON.stringify(bad));});
  test('Scheduling uses start-to-start interval and correct off-time',()=>{const r=calc({dutyLimit:1,interval:10});close(r.minInterval,r.toa*100);close(r.minOffTime,r.toa*99);close(r.duty,10*r.toa);close(r.maxPacketsHour,36/r.toa);assert(calc({interval:.001}).warnings.some(w=>w.includes('impossible')),'overlap flagged');});
  test('Legacy airtime agrees with independently expressed classic equation (chip correction)',()=>{for(let sf=7;sf<=12;sf++)for(let cr=1;cr<=4;cr++)for(const p of [1,8,16,32,64,253,255])for(const implicit of [0,1])for(const crc of [false,true]){const r=calc({sf,cr,payload:p,header:implicit?'implicit':'explicit',crc});const de=Number(r.ldro);const n=8+Math.max(0,Math.ceil((8*p-4*sf+28+16*Number(crc)-20*implicit)/(4*(sf-2*de))))*(cr+4);const expected=(8+4.25+n)*2**sf/125000-1/125000;close(r.toa,expected);}});
  test('All SF/BW/CR combinations: timing sums, finite metrics, payload monotonicity',()=>{let count=0;for(const bw of E.bandwidths)for(let sf=5;sf<=12;sf++)for(const cr of E.codingRates)for(const header of ['explicit','implicit']){const r=calc({bandwidth:bw.hz,sf,cr:cr.code,header});assert(r.valid,'valid matrix');assert(r.toa>0&&Number.isFinite(r.payloadBitrate)&&r.sensitivity<0,'finite results');close(r.segments.reduce((n,s)=>n+s.duration,0),r.toa);close(r.segments.at(-1).end,r.toa);assert(calc({bandwidth:bw.hz,sf,cr:cr.code,header,payload:33}).toa>=r.toa,'payload monotonic');count++;}assert(count===1728,'1728 combinations');});
  function report(){const failures=results.filter(r=>!r.pass);document.getElementById('summary').textContent=results.length+' checks / '+failures.length+' failures';document.getElementById('summary').className=failures.length?'fail':'pass';document.getElementById('report').textContent=results.map(r=>(r.pass?'PASS ':'FAIL ')+r.name+(r.error?'\n  '+r.error:'')).join('\n');document.body.dataset.testStatus=failures.length?'failed':'passed';}
  const iframe=document.getElementById('app');
  function integration(){
    try {
      const w=iframe.contentWindow,d=iframe.contentDocument;
      if(!w.Workbench)throw Error('Workbench did not load');
      test('UI: initial render and no missing output',()=>{assert(w.Workbench.getCurrent().valid,'initial valid');assert(d.getElementById('metric-toa').textContent!=='—','metric rendered');assert(d.querySelectorAll('.coding-row').length===9,'nine rates');});
      test('UI: physical timeline fills its track at correct proportions',()=>{d.getElementById('reset').click();const track=d.getElementById('timeline'),regions=track.querySelectorAll('button'),rect=track.getBoundingClientRect();close(regions[regions.length-1].getBoundingClientRect().right,rect.right,1);const usable=rect.width-2*(regions.length-1);const expected=w.Workbench.getCurrent().segments[0].duration/w.Workbench.getCurrent().toa;close(regions[0].getBoundingClientRect().width/usable,expected,.002);});
      test('UI: default LoRa tab shows symbol time and separates all link inputs/results',()=>{assert(!d.getElementById('lora-panel').hidden&&d.getElementById('link-panel').hidden,'LoRa is default');assert(d.getElementById('metric-symbol-time').textContent.replace(/\s/g,'')==='1.024ms','symbol time metric');assert(d.getElementById('metric-budget').closest('[role=tabpanel]').id==='link-panel','budget moved');for(const field of ['txPower','fadeMargin','boost','sensitivityMode','customSensitivity','txGain','rxGain','txLoss','rxLoss','pathLoss'])assert(d.getElementById(field).closest('[role=tabpanel]').id==='link-panel',field+' moved');assert(d.getElementById('dutyLimit').closest('[role=tabpanel]').id==='lora-panel','scheduling stays with LoRa');});
      test('UI: tabs preserve inputs and link edits update shared calculations',()=>{d.getElementById('tab-link').click();assert(d.getElementById('lora-panel').hidden&&!d.getElementById('link-panel').hidden,'link visible');const power=d.getElementById('txPower');power.value='20';power.dispatchEvent(new w.Event('input',{bubbles:true}));close(w.Workbench.getCurrent().radioBudget,147.5);assert(d.getElementById('metric-budget').textContent.includes('147.5'),'link card refreshed');d.getElementById('edit-lora').click();d.querySelector('[data-sf="8"]').click();close(w.Workbench.getCurrent().symbolTime,.002048);d.getElementById('tab-link').click();assert(power.value==='20','power kept');assert(d.getElementById('link-profile').textContent.includes('SF8'),'shared SF');close(w.Workbench.getCurrent().radioBudget,150.5);d.getElementById('reset-link').click();assert(d.getElementById('sf').value==='8','reset link preserves SF');d.getElementById('tab-lora').click();d.getElementById('reset').click();});
      test('UI: keyboard navigation selects and focuses tabs',()=>{const tab=d.getElementById('tab-lora');tab.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));assert(d.getElementById('tab-link').getAttribute('aria-selected')==='true','arrow selects link');assert(d.activeElement===d.getElementById('tab-link'),'keyboard focus follows selection');d.getElementById('tab-link').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Home',bubbles:true}));assert(tab.getAttribute('aria-selected')==='true','Home selects LoRa');});
      test('UI: hidden-tab validation can navigate to the input that needs fixing',()=>{const p=d.getElementById('pathLoss');p.value='-1';p.dispatchEvent(new w.Event('input',{bubbles:true}));assert(!d.getElementById('errors').hidden,'shared error visible');d.querySelector('[data-error-field="pathLoss"]').click();assert(!d.getElementById('link-panel').hidden,'error opens link tab');assert(d.activeElement===p,'invalid field focused');p.value='120';p.dispatchEvent(new w.Event('input',{bubbles:true}));assert(w.Workbench.getCurrent().valid,'recovered');d.getElementById('tab-lora').click();});
      test('UI: comparison follows the selected tab while retaining complete setups',()=>{d.getElementById('clear-pins').click();d.getElementById('pin').click();const table=d.getElementById('comparison-content');assert(table.textContent.includes('Symbol time')&&!table.textContent.includes('Radio link budget'),'LoRa rows');d.getElementById('tab-link').click();assert(table.textContent.includes('Radio link budget')&&!table.textContent.includes('Time on air'),'link rows');assert(w.Workbench.getPins().length===1,'pin retained across tabs');d.getElementById('clear-pins').click();d.getElementById('tab-lora').click();});
      test('UI: implicit correction reaches the card, coding sweep, pin and throughput', () => {
        d.getElementById('reset').click();
        d.getElementById('clear-pins').click();
        d.querySelector('[data-cr="8"]').click();
        assert(d.getElementById('metric-toa').textContent.includes('~ 82.168'), 'explicit estimate');
        const header = d.getElementById('header');
        header.value = 'implicit';
        header.dispatchEvent(new w.Event('input', {bubbles:true}));
        const result = w.Workbench.getCurrent();
        assert(result.convolutionalOverheadBits === 8 && result.airtimeModel === 'gen4-implicit-8bit', 'implicit correction active');
        assert(d.getElementById('metric-toa').textContent.includes('~ 77.048'), 'implicit estimate');
        assert(d.getElementById('toa-detail').textContent.includes('63 data symbols'), 'symbol count');
        assert(d.querySelector('[data-cr="8"]').textContent.includes('~ 77.048 ms'), 'coding sweep');
        d.getElementById('pin').click();
        const pinned = d.getElementById('comparison-content').textContent;
        assert(pinned.includes('~ 77.048 ms') && pinned.includes('~ 3.323 kbps'), 'pinned airtime and throughput');
        assert(d.getElementById('warnings').textContent.includes('Implicit CR8'), 'implicit CR8 scope visible');
        d.getElementById('clear-pins').click();
        d.getElementById('reset').click();
      });
      test('UI: reset, SF5 preamble, convolutional selection, errors and recovery',()=>{d.getElementById('reset').click();d.querySelector('[data-sf="5"]').click();assert(d.getElementById('preamble').value==='12','recommended preamble');d.querySelector('[data-cr="8"]').click();assert(w.Workbench.getCurrent().airtimeEstimated,'SF5 extrapolation qualified');assert(d.getElementById('assumptions').open,'assumptions visible');const p=d.getElementById('payload');p.value='254';p.dispatchEvent(new w.Event('input',{bubbles:true}));assert(!d.getElementById('errors').hidden,'validation shown');assert(d.getElementById('pin').disabled,'pin disabled');p.value='32';p.dispatchEvent(new w.Event('input',{bubbles:true}));assert(d.getElementById('errors').hidden,'recovered');});
      test('UI: pin four, restore a setup, remove and clear',()=>{d.getElementById('clear-pins').click();for(let i=0;i<4;i++)d.getElementById('pin').click();assert(w.Workbench.getPins().length===4,'four pins');assert(d.getElementById('pin').disabled,'limit');d.querySelector('[data-load="0"]').click();assert(w.Workbench.getCurrent().config.cr===8,'loaded CR8');d.querySelector('[data-remove="0"]').click();assert(w.Workbench.getPins().length===3,'removed');d.getElementById('clear-pins').click();assert(w.Workbench.getPins().length===0,'clear');d.getElementById('reset').click();});
      test('UI: HF preset applies hardware TX power limit',()=>{d.querySelector('[data-frequency="2450"]').click();assert(w.Workbench.getCurrent().valid,'HF valid');assert(Number(d.getElementById('txPower').value)===12,'HF power');d.getElementById('reset').click();});
      test('UI: JSON export preserves corrected symbols, model qualifications, and pinned setups',()=>{d.querySelector('[data-cr="9"]').click();d.getElementById('pin').click();let captured;const NativeBlob=w.Blob,nativeClick=w.HTMLAnchorElement.prototype.click;w.Blob=class extends NativeBlob{constructor(parts,options){super(parts,options);captured=JSON.parse(parts[0]);}};w.HTMLAnchorElement.prototype.click=function(){if(!this.download)nativeClick.call(this);};try{d.getElementById('export').click();assert(captured.schemaVersion===1,'schema');assert(captured.config.cr===9&&captured.results.airtimeEstimated,'model flag');assert(captured.results.dataSymbols===88&&captured.results.convolutionalOverheadBits===8,'corrected symbols exported');assert(captured.results.airtimeModel==='gen4-explicit-8bit','model recorded');assert(captured.sources.gen4AirtimeCorrection.includes('docs/METHODS.md#gen4'),'correction source');assert(captured.comparisons.length===1&&captured.comparisons[0].results.dataSymbols===88,'corrected pins exported');assert(captured.limitations.length>=2,'limitations exported');}finally{w.Blob=NativeBlob;w.HTMLAnchorElement.prototype.click=nativeClick;d.getElementById('clear-pins').click();d.getElementById('reset').click();}});
      test('UI: both tabs fit an actual 390px viewport',()=>{iframe.style.width='390px';for(const name of ['link','lora']){d.getElementById('tab-'+name).click();const width=d.documentElement.clientWidth;assert(w.innerWidth===390,'expected 390px viewport, got '+w.innerWidth);assert(d.documentElement.scrollWidth<=width+1,name+' overflow '+d.documentElement.scrollWidth+' vs '+width);}iframe.style.width='1400px';});
    } catch(e) {results.push({name:'Browser integration access (open via HTTP or allow file access for headless QA)',pass:false,error:e.message});}
    report();
  }
  if(iframe.contentWindow.Workbench)integration();else iframe.addEventListener('load',integration,{once:true});
  report();
})();
