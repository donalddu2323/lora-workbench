(function () {
  'use strict';
  const engine=window.LR2021, $=id=>document.getElementById(id);
  const numeric=['frequency','sf','bandwidth','cr','payload','preamble','txPower','txGain','rxGain','txLoss','rxLoss','fadeMargin','pathLoss','customSensitivity','dutyLimit','interval'];
  const fields=Object.keys(engine.defaults), storeKey='lr2021-workbench-v1';
  let pins=[], current=null, toastTimer, storageOK=true, activeTab='lora';
  const linkFields=fields.filter(k=>$(k).form===$('link-configuration'));
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number=(v,d=3)=>Number(v).toLocaleString('en-US',{maximumFractionDigits:d});
  function duration(v,d=3) { return v<0.001?number(v*1e6,d)+' µs':v<1?number(v*1000,d)+' ms':number(v,d)+' s'; }
  function bitrate(v) {return v>=1000?number(v/1000,3)+' kbps':number(v,2)+' bps';}
  const estimateMark = r => r.airtimeEstimated ? '~ ' : '';
  function metric(id,value,unit) { $(id).innerHTML=esc(value)+'<small>'+esc(unit)+'</small>'; }
  function toast(message) { $('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3800); }
  function read() {
    const c={};fields.forEach(k=>{const el=$(k);c[k]=typeof engine.defaults[k]==='boolean'?el.checked:numeric.includes(k)?(el.value.trim()===''?NaN:Number(el.value)):el.value;});return c;
  }
  function write(c) {fields.forEach(k=>{if(typeof engine.defaults[k]==='boolean')$(k).checked=c[k];else $(k).value=c[k];});}
  function selectTab(name,focusTab=false) {
    activeTab=name;
    ['lora','link'].forEach(tab=>{const selected=tab===name;$(tab+'-panel').hidden=!selected;$('tab-'+tab).setAttribute('aria-selected',String(selected));$('tab-'+tab).tabIndex=selected?0:-1;});
    if(focusTab)$('tab-'+name).focus();
    renderComparison();
  }
  function clampTxPower() {
    const min=Number($('frequency').value)>=1500?-19.5:-9.5,max=Number($('frequency').value)>=1500?12:22;
    const old=Number($('txPower').value);
    if(Number.isFinite(old)&&old>=min&&old<=max)return false;
    $('txPower').value=Number.isFinite(old)?Math.min(max,Math.max(min,old)):engine.defaults.txPower;
    return true;
  }
  function persist() {
    try {localStorage.setItem(storeKey,JSON.stringify({version:1,config:current&&current.valid?current.config:engine.defaults,pins}));}
    catch(e) {storageOK=false;}
  }
  function restore() {
    try {
      const data=JSON.parse(localStorage.getItem(storeKey));
      if(data && data.version===1) {
        const restored=engine.calculate(data.config);
        if(restored.valid) write(restored.config);
        if(Array.isArray(data.pins)) pins=data.pins.slice(0,4).filter(c=>c && engine.calculate(c).valid).map(c=>engine.calculate(c).config);
      }
    } catch(e) {storageOK=false;}
  }
  function list(id,rows) {$(id).innerHTML=rows.map(([label,value,unit])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+(unit?'<small>'+esc(unit)+'</small>':'')+'</dd></div>').join('');}
  function synchronize(c) {
    document.querySelectorAll('[data-sf]').forEach(b=>{const active=Number(b.dataset.sf)===c.sf;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
    document.querySelectorAll('[data-frequency]').forEach(b=>b.classList.toggle('selected',Number(b.dataset.frequency)===c.frequency));
    $('path-label').textContent=c.frequency>=1500?'HF PATH':'LF PATH';
    $('custom-sensitivity-field').hidden=c.sensitivityMode!=='custom';
    $('customSensitivity').disabled=c.sensitivityMode!=='custom';
    $('txPower').min=c.frequency>=1500?-19.5:-9.5;$('txPower').max=c.frequency>=1500?12:22;
    $('payload').max=c.cr>4&&c.crc?253:255;
    const r=engine.codingRates.find(x=>x.code===c.cr);
    $('coding-info').innerHTML=r?'<b>CR'+r.code+' / '+esc(r.ratio)+'</b> · '+esc(r.family)+'<br>'+number(100*(r.denominator/4-1),0)+'% FEC overhead'+(r.estimated?' · <b>Modeled airtime</b>':''):'';
    $('active-profile').textContent='SF'+c.sf+' / '+(c.bandwidth/1000)+' kHz / CR'+c.cr;
    $('link-profile').textContent=c.frequency+' MHz · SF'+c.sf+' / '+(c.bandwidth/1000)+' kHz / CR'+c.cr;
  }
  function segmentSymbols(s) {
    const unit = s.symbols === 1 ? ' symbol' : ' symbols';
    return number(s.symbols, 4) + unit + (s.name === 'SFD' ? ' − 1 chip' : '');
  }

  function segmentTiming(s) {
    return segmentSymbols(s) + ' · ' + duration(s.duration);
  }

  function renderTimeline(r) {
    $('timeline').innerHTML=r.segments.map((s,i)=>'<button type="button" class="'+s.color+'" style="flex:'+(100*s.duration/r.toa)+' 1 0" data-segment="'+i+'" title="'+esc(s.name+': '+segmentTiming(s)+'; '+s.description)+'" aria-label="'+esc(s.name+', '+segmentTiming(s))+'">'+(s.duration/r.toa>.07?'<span class="segment-label">'+esc(s.name.toUpperCase())+'</span>':'')+'</button>').join('');
    $('time-axis').innerHTML=[0,.25,.5,.75,1].map(t=>'<span>'+(t ? estimateMark(r) : '')+esc(duration(r.toa*t,2))+'</span>').join('');
    $('timeline-legend').innerHTML = r.segments.map((s, i) => `
      <button type="button" class="legend-item ${s.color}" data-segment="${i}">
        <span class="swatch"></span>
        <span>${esc(s.name)}
          <small class="segment-symbols">${esc(segmentSymbols(s))}</small>
          <small>${esc(duration(s.duration))}</small>
        </span>
      </button>`).join('');
    $('timing-rows').innerHTML=r.segments.map(s=>'<tr><td>'+esc(s.name)+'</td><td>'+number(s.symbols,4)+(s.name==='SFD'?' − 1 chip':'')+'</td><td>'+esc(duration(s.start))+'</td><td>'+esc(duration(s.duration))+'</td><td>'+esc(duration(s.end))+'</td></tr>').join('');
    $('logical-packet').innerHTML='<span>PHY FIELDS</span>'+(r.config.header==='explicit'?'<span class="on">Header + header check</span>':'<span>Implicit · No header</span>')+'<span>'+r.config.payload+' B payload</span><span>'+(r.config.crc?'2 B CRC':'CRC off')+'</span><span>FEC '+r.rate.ratio+'</span>';
    $('packet-total').textContent=estimateMark(r)+number(r.totalSymbols,5)+' symbol periods';
    $('timing-basis').textContent=r.airtimeEstimated?'MODELED · CR'+r.config.cr:'SYMBOL / CHIP MODEL';
    $('timing-basis').classList.toggle('estimated',r.airtimeEstimated);
  }
  function renderCoding(c) {
    const variants=engine.codingRates.map(rate=>engine.calculate(Object.assign({},c,{cr:rate.code})));
    const max=Math.max(...variants.filter(r=>r.valid).map(r=>r.toa));
    $('coding-chart').innerHTML=variants.map((r,i)=>{
      const cr=engine.codingRates[i], active=c.cr===cr.code;
      if(!r.valid) return '<button type="button" class="coding-row" disabled title="'+esc(r.errors.map(e=>e.message).join(' '))+'"><span class="coding-name"><b>'+cr.ratio+'</b><small>'+esc(cr.family)+'</small></span><span class="coding-rate">Invalid payload</span><span>—</span></button>';
      const family=cr.code<=4?'Short':cr.code<=7?'Long':'Conv. + LI';
      return '<button type="button" class="coding-row'+(active?' active':'')+'" data-cr="'+cr.code+'" aria-pressed="'+active+'" aria-label="Apply '+esc(cr.name)+(r.airtimeEstimated?', estimated airtime':'')+'"><span class="coding-name"><b>'+cr.ratio+'</b><small>'+family+' · CR'+cr.code+'</small></span><span class="chart-duration"><span class="chart-track"><span style="width:'+100*r.toa/max+'%"></span></span><span>'+estimateMark(r)+esc(duration(r.toa))+'</span></span><span class="coding-rate">'+esc(bitrate(r.nominalBitrate))+'</span></button>';
    }).join('');
  }
  function render() {
    const c=read();synchronize(c);current=engine.calculate(c);
    fields.forEach(k=>$(k).removeAttribute('aria-invalid'));
    $('errors').hidden=current.valid;$('results').hidden=!current.valid;$('link-results').hidden=!current.valid;
    $('pin').disabled=!current.valid||pins.length>=4;$('export').disabled=!current.valid;
    $('result-status').textContent=current.valid?(current.airtimeEstimated?'MODELED AIRTIME':'PHY CALCULATION'):'CHECK INPUTS';
    $('result-status').classList.toggle('estimated',current.valid&&current.airtimeEstimated);
    if(!current.valid) {
      $('errors').innerHTML='<strong>Check your configuration</strong><ul>'+current.errors.map(e=>'<li>'+esc(e.message)+' <button type="button" class="text-button" data-error-field="'+esc(e.field)+'">Edit '+(linkFields.includes(e.field)?'link':'LoRa')+' input →</button></li>').join('')+'</ul>';
      current.errors.forEach(e=>$(e.field).setAttribute('aria-invalid','true'));return;
    }
    const r=current;
    const toaUnit=r.toa<.001?'µs':r.toa<1?'ms':'s',toaValue=r.toa<.001?r.toa*1e6:r.toa<1?r.toa*1e3:r.toa;
    metric('metric-toa',estimateMark(r)+number(toaValue,3),toaUnit);
    metric('metric-bitrate',number(r.nominalBitrate/(r.nominalBitrate>=1000?1000:1),3),r.nominalBitrate>=1000?'kbps':'bps');
    metric('metric-sensitivity',number(r.sensitivity,2),'dBm');metric('metric-budget',number(r.radioBudget,2),'dB');
    metric('metric-symbol-time',number(r.symbolTime<.001?r.symbolTime*1e6:r.symbolTime*1000,5),r.symbolTime<.001?'µs':'ms');
    $('symbol-detail').textContent='2^SF / BW · '+number(r.symbolRate,3)+' symbols/s';
    $('chirp-detail').textContent='Chirp slope: '+number(r.chirpSlope/1e6,3)+' kHz/ms';
    $('chirp-detail').title='Sweep magnitude = BW² / 2^SF. Inverse slope = 2^SF / BW² = '+number(r.inverseChirpSlope*1e9,3)+' µs/kHz.';
    metric('metric-eirp',number(r.eirp,2),'dBm');metric('metric-path-loss',number(r.maxPathLoss,2),'dB');metric('metric-margin',number(r.margin,2),'dB');
    $('toa-detail').textContent=r.airtimeEstimated?'CR'+c.cr+' · '+number(r.dataSymbols,0)+' data symbols · +8 bits before FEC':c.payload+' bytes · '+number(r.dataSymbols,0)+' data symbols · LDRO '+(r.ldro?'on':'off');
    $('sensitivity-detail').textContent=r.sensitivityBasis+(c.sensitivityMode==='reference'?' · '+(c.boost?'Boosted RX':'Boost-off adjustment'):'');
    $('budget-detail').textContent=c.sensitivityMode==='custom'?'Uses your sensitivity measurement':'Uses '+(r.reference.crBaseline?'CR4/5 baseline':'reference sensitivity');
    renderTimeline(r);
    list('modem-values',[
      ['Symbol time',number(r.symbolTime*1000,5),'ms'],['Symbol rate',number(r.symbolRate,3),'sym/s'],
      ['Chip time',number(r.chipTime*1e6,5),'µs'],['Chip rate',number(r.chipRate/1000,5),'kchip/s'],
      ['Raw modulation rate',bitrate(r.rawBitrate)],['Net payload throughput',estimateMark(r)+bitrate(r.payloadBitrate)],
      ['Payload bits',number(r.payloadBits,0),'bits'],
      ['Airtime per payload bit',estimateMark(r)+duration(r.timePerPayloadBit)+'/bit'],
      ['FEC overhead',number(r.fecOverhead,0),'%'],['Data capacity / symbol',number(r.bitsPerSymbol*4/r.rate.denominator,3),'bits'],
      ['Preamble + synchronization',duration(r.preambleTime)],['Coded data time',duration(r.dataTime)],
      ['Actual duty cycle',estimateMark(r)+number(r.duty,4),'%'],['Min. interval at '+c.dutyLimit+'%',duration(r.minInterval)],
      ['Min. off-time',duration(r.minOffTime)],['Packets / hour at target',number(r.maxPacketsHour,2)]
    ]);
    $('efficiency-label').textContent=number(r.efficiency,1)+'%';$('efficiency-fill').style.width=Math.max(0,Math.min(100,r.efficiency))+'%';
    list('link-values',[
      ['EIRP',number(r.eirp,2),'dBm'],['Max. path loss',number(r.maxPathLoss,2),'dB'],
      ['Path loss after fade reserve',number(r.designPathLoss,2),'dB'],['Assumed path loss',number(c.pathLoss,2),'dB'],
      ['Received signal',number(r.rxPower,2),'dBm'],['Link margin',number(r.margin,2),'dB'],
      ['Fade reserve',number(c.fadeMargin,2),'dB'],['Thermal noise (290 K)',number(r.thermalNoise,2),'dBm']
    ]);
    $('link-basis').textContent=c.sensitivityMode==='custom'?'MEASURED RX':r.reference.crBaseline?'CR4/5 BASELINE':r.reference.method==='table'?'TYPICAL RX':'ESTIMATED RX';
    $('margin-summary').innerHTML='<span>'+(r.designMargin>=0?'Margin after fade reserve':'Shortfall after fade reserve')+'</span><strong>'+number(r.designMargin,2)+' dB</strong>';
    $('margin-summary').classList.toggle('negative',r.designMargin<0);
    renderCoding(c);
    const linkNote=w=>/^(Sensitivity|No matching sensitivity|HF sensitivity|LF sensitivity)/.test(w);
    const radioNotes=r.warnings.filter(w=>!linkNote(w)),linkNotes=r.warnings.filter(linkNote);
    $('warnings').innerHTML=radioNotes.map(w=>'<li>'+esc(w)+'</li>').join('')+'<li>Bitrates describe the PHY. Packet throughput includes airtime overhead and assumes no acknowledgments, retries, or inter-packet gaps. Scheduling results use your duty target.</li>';
    $('note-count').textContent=(radioNotes.length+1)+' notes';
    $('link-warnings').innerHTML=linkNotes.map(w=>'<li>'+esc(w)+'</li>').join('')+'<li>Thermal noise excludes receiver noise figure and external interference. Antenna gains and losses affect the system path-loss allowance, not the radio-only link budget.</li>';
    $('link-note-count').textContent=(linkNotes.length+1)+' notes';
    if(r.airtimeEstimated) $('assumptions').open=true;
    persist();
  }
  function compareValue(c,kind) {
    const r=engine.calculate(c);if(!r.valid)return 'Invalid';
    const values={setup:'SF'+c.sf+' / '+number(c.bandwidth/1000,5)+' kHz',frequency:number(c.frequency,3)+' MHz',coding:'CR'+c.cr+' · '+r.rate.ratio+' · '+(c.cr<=4?'Short':c.cr<=7?'Long':'Conv. + LI'),packet:c.payload+' B / '+c.preamble+' preamble / '+c.header,toa:estimateMark(r)+duration(r.toa),symbol:duration(r.symbolTime),rate:bitrate(r.nominalBitrate),throughput:estimateMark(r)+bitrate(r.payloadBitrate),sensitivity:number(r.sensitivity,2)+' dBm',tx:number(c.txPower,2)+' dBm',budget:number(r.radioBudget,2)+' dB',path:number(r.designPathLoss,2)+' dB',margin:number(r.designMargin,2)+' dB'};
    let label='';
    if(['toa','throughput'].includes(kind)&&r.airtimeEstimated) label='Modeled estimate';
    if(['sensitivity','budget','path','margin'].includes(kind)) label=r.sensitivityBasis;
    return esc(values[kind])+(label?'<small>'+esc(label)+'</small>':'');
  }
  function renderComparison() {
    $('pin-count').textContent=pins.length+' / 4';$('clear-pins').disabled=!pins.length;
    $('pin').disabled=!current||!current.valid||pins.length>=4;
    if(!pins.length) {$('comparison-content').innerHTML='<div class="empty-state"><span>＋</span><div><h3>A little perspective goes a long way.</h3><p>Pin up to four setups to compare '+(activeTab==='link'?'sensitivity, link budget, and margin':'airtime, symbol time, and throughput')+' side by side.</p></div></div>';return;}
    const rows=activeTab==='link'?[['Modulation','setup'],['Frequency','frequency'],['Coding','coding'],['TX power','tx'],['Sensitivity','sensitivity'],['Radio link budget','budget'],['Path loss after reserve','path'],['Margin after reserve','margin']]:[['Modulation','setup'],['Frequency','frequency'],['Coding','coding'],['Packet','packet'],['Time on air','toa'],['Symbol time','symbol'],['Nominal bitrate','rate'],['Payload throughput','throughput'],['Sensitivity','sensitivity']];
    $('comparison-content').innerHTML='<div class="table-scroll"><table class="comparison-table"><thead><tr><th>PARAMETER</th>'+pins.map((c,i)=>'<th><b>Setup '+(i+1)+'</b><span>SF'+c.sf+' · CR'+c.cr+'</span><div class="comparison-actions"><button data-load="'+i+'">Load</button><button data-remove="'+i+'" aria-label="Remove setup '+(i+1)+'">Remove</button></div></th>').join('')+'</tr></thead><tbody>'+rows.map(([label,kind])=>'<tr><td>'+esc(label)+'</td>'+pins.map(c=>'<td>'+compareValue(c,kind)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  }
  function changeSf(sf) {
    const oldSf=Number($('sf').value), p=Number($('preamble').value);
    if(p===(oldSf<=6?12:8)) $('preamble').value=sf<=6?12:8;
    $('sf').value=sf;render();
  }
  engine.bandwidths.forEach(b=>{const o=document.createElement('option');o.value=b.hz;o.textContent=b.name+' kHz'+(b.alias?' · nominal 800':'');$('bandwidth').append(o);});
  for(let sf=5;sf<=12;sf++) {
    const o=document.createElement('option');o.value=sf;o.textContent='SF'+sf;$('sf').append(o);
    const b=document.createElement('button');b.type='button';b.dataset.sf=sf;b.textContent=sf;b.setAttribute('aria-label','Spreading factor '+sf);$('sf-buttons').append(b);
  }
  const groups={};engine.codingRates.forEach(r=>{if(!groups[r.family]){const g=document.createElement('optgroup');g.label=r.family;groups[r.family]=g;$('cr').append(g);}const o=document.createElement('option');o.value=r.code;o.textContent='CR'+r.code+' · '+r.ratio+(r.estimated?' · New / modeled':'');groups[r.family].append(o);});
  write(engine.defaults);restore();
  ['configuration','link-configuration'].forEach(id=>{$(id).addEventListener('submit',e=>e.preventDefault());$(id).addEventListener('input',e=>{if(e.target.id!=='sf')render();});});
  ['lora','link'].forEach(name=>$('tab-'+name).addEventListener('click',()=>selectTab(name)));
  document.querySelector('[role="tablist"]').addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();selectTab(e.key==='Home'?'lora':e.key==='End'?'link':activeTab==='lora'?'link':'lora',true);
  });
  $('edit-lora').addEventListener('click',()=>selectTab('lora',true));
  $('errors').addEventListener('click',e=>{const button=e.target.closest('[data-error-field]');if(!button)return;const field=button.dataset.errorField;selectTab(linkFields.includes(field)?'link':'lora');$(field).focus();});
  $('sf').addEventListener('change',render);
  $('sf-buttons').addEventListener('click',e=>{const b=e.target.closest('[data-sf]');if(b)changeSf(Number(b.dataset.sf));});
  document.querySelectorAll('[data-frequency]').forEach(b=>b.addEventListener('click',()=>{
    const freq=Number(b.dataset.frequency);$('frequency').value=freq;
    if(freq>=1500 && Number($('txPower').value)>12){$('txPower').value=12;toast('HF preset: TX power reduced to the +12 dBm hardware limit.');}
    if(freq<1500 && Number($('txPower').value)<-9.5){$('txPower').value=-9.5;toast('LF preset: TX power raised to the −9.5 dBm hardware limit.');}
    render();
  }));
  $('coding-chart').addEventListener('click',e=>{const b=e.target.closest('[data-cr]');if(b){$('cr').value=b.dataset.cr;render();}});
  function segmentClick(e) {const b=e.target.closest('[data-segment]');if(b&&current.valid){const s=current.segments[Number(b.dataset.segment)];toast(s.name+': '+segmentTiming(s)+' · '+s.description);}}
  $('timeline').addEventListener('click',segmentClick);$('timeline-legend').addEventListener('click',segmentClick);
  $('reset').addEventListener('click',()=>{const c=read();fields.filter(k=>!linkFields.includes(k)).forEach(k=>c[k]=engine.defaults[k]);write(c);const adjusted=clampTxPower();render();toast('LoRa parameters reset. Link parameters kept.'+(adjusted?' TX power adjusted to the LF limit.':''));});
  $('reset-link').addEventListener('click',()=>{const c=read();linkFields.forEach(k=>c[k]=engine.defaults[k]);write(c);clampTxPower();render();toast('Link parameters reset. LoRa parameters kept.');});
  $('pin').addEventListener('click',()=>{if(!current.valid||pins.length>=4)return;pins.push(Object.assign({},current.config));persist();renderComparison();toast('Setup '+pins.length+' pinned'+(storageOK?'.':' for this session. Browser storage is unavailable.'));});
  $('clear-pins').addEventListener('click',()=>{pins=[];persist();renderComparison();});
  $('comparison-content').addEventListener('click',e=>{
    const remove=e.target.closest('[data-remove]'),load=e.target.closest('[data-load]');
    if(remove){pins.splice(Number(remove.dataset.remove),1);persist();renderComparison();}
    if(load){write(pins[Number(load.dataset.load)]);render();$(activeTab==='link'?'link-configuration':'configuration').scrollIntoView({block:'start'});toast('Pinned setup loaded.');}
  });
  $('export').addEventListener('click',()=>{
    if(!current.valid)return;
    const exported={schemaVersion:1,tool:'LR2021 LoRa Workbench',config:current.config,results:current,
      comparisons:pins.map(c=>({config:c,results:engine.calculate(c)})),
      sources:{datasheet:'DS.LR20xx rev2.1 (April 2026)',applicationNote:'AN1200.102 rev1.0',gen4AirtimeCorrection:'docs/METHODS.md#gen4-convolutional-correction-and-validation-limits',methods:'docs/METHODS.md'},
      limitations:['Gen4 convolutional airtime uses 8 extra bits in both header modes. Measurements cover selected explicit CR8/CR9 and implicit CR9 packets at SF7–SF10 with CRC on and LDRO off. Other configurations use the same empirical model.','Published sensitivity is a CR4/5 reference. Other coding modes have no assumed coding gain.']};
    const url=URL.createObjectURL(new Blob([JSON.stringify(exported,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='lr2021-sf'+current.config.sf+'-cr'+current.config.cr+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Configuration, results, and assumptions exported.');
  });
  render();renderComparison();
  window.Workbench={render,read,duration,bitrate,getCurrent:()=>current,getPins:()=>pins.map(c=>Object.assign({},c))};
})();
