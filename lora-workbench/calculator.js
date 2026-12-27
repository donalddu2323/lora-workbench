/* LR2021 radio, link budget, and packet analysis. Load airtime.js first. */
(function (root) {
  'use strict';
  const {
    calculateAirtime, bandwidths, codingRates, packetDefaults, recommendedLdro,
    validatePacket, checkRange
  } = root.LR2021Airtime;
  // SF5...SF12, boosted reference design, CR4/5, 1% PER.
  // DS.LR20xx rev2.1 tables 3-17 and 3-18. Nominal 800/400/200 rows
  // refer to BW codes 0xF/0xE/0xD (812.5/406.25/203.125 kHz actual).
  const sensitivityLF = {
    31250:[-128,-130.5,-133,-135.5,-138,-142,-144.5,-147],
    62500:[-124.5,-126.5,-129,-132,-135,-137.5,-140.5,-143],
    125000:[-122,-125,-127.5,-130.5,-133,-136,-138.5,-141.5],
    203125:[-119,-122.5,-125,-128,-131,-133.5,-136,-139],
    250000:[-119,-122,-124.5,-127.5,-130,-133,-135.5,-138.5],
    406250:[-117,-120,-122.5,-125.5,-128.5,-130.5,-134,-136.5],
    500000:[-116,-119,-122,-124.5,-127.5,-130,-133,-135.5],
    812500:[-113,-115.5,-118,-121,-124,-126.5,-130,-132],
    1000000:[-112.5,-115.5,-118,-120,-123,-126,-129,-131]
  };
  const sensitivityHF = {
    203125:[-117,-120,-123,-125.5,-128.5,-131,-134,-137],
    406250:[-114,-117,-119.5,-123,-125.5,-128,-131,-134],
    500000:[-112.5,-116,-118.5,-121.5,-124,-127,-129.5,-132.5],
    812500:[-111,-114,-116.5,-119.5,-122.5,-125,-128,-130.5],
    1000000:[-110,-113,-115.5,-118.5,-121.5,-123.5,-126.5,-129.5]
  };
  const defaults = Object.freeze({ frequency:868, ...packetDefaults, boost:true,
    txPower:14, txGain:0, rxGain:0, txLoss:0, rxLoss:0, fadeMargin:10,
    pathLoss:120, sensitivityMode:'reference', customSensitivity:-127.5,
    dutyLimit:1, interval:10 });

  function validateRadio(c) {
    const errors = [];
    const number = (key, min, max) => checkRange(errors, c, key, min, max);
    number('frequency',150,2500);
    if(Number.isFinite(c.frequency) && c.frequency>960 && c.frequency<1500) errors.push({field:'frequency',message:'Use the LF path (150–960 MHz) or HF path (1500–2500 MHz).'});
    number('txPower',c.frequency>=1500?-19.5:-9.5,c.frequency>=1500?12:22);
    if(Number.isFinite(c.txPower) && !Number.isInteger(c.txPower*2)) errors.push({field:'txPower',message:'TX power uses 0.5 dB steps.'});
    ['txGain','rxGain'].forEach(k=>number(k,-50,100));
    ['txLoss','rxLoss'].forEach(k=>number(k,0,100));
    number('fadeMargin',0,100); number('pathLoss',0,300);
    if(c.sensitivityMode==='custom') number('customSensitivity',-180,0);
    number('dutyLimit',0.001,100); number('interval',0.000001,1e9);
    if(!['reference','custom'].includes(c.sensitivityMode)) errors.push({field:'sensitivityMode',message:'Choose reference or measured sensitivity.'});
    if (typeof c.boost !== 'boolean') errors.push({field:'boost',message:'boost must be on or off.'});
    if(c.frequency<434 && c.bandwidth>500000) errors.push({field:'bandwidth',message:'Bandwidth above 500 kHz requires an RF frequency of at least 434 MHz (datasheet table 3-8).'});
    return errors;
  }

  function validate(c) {
    return validatePacket(c).concat(validateRadio(c));
  }
  function referenceSensitivity(c) {
    const hf=c.frequency>=1500, table=hf?sensitivityHF:sensitivityLF;
    const keys=Object.keys(table).map(Number).sort((a,b)=>a-b);
    let value, method='table';
    if(table[c.bandwidth]) value=table[c.bandwidth][c.sf-5];
    else {
      const lower=keys.filter(x=>x<c.bandwidth).pop(), upper=keys.find(x=>x>c.bandwidth);
      if(lower && upper) {
        const f=Math.log(c.bandwidth/lower)/Math.log(upper/lower);
        value=table[lower][c.sf-5]*(1-f)+table[upper][c.sf-5]*f;
        method='interpolated';
      } else {
        const nearest=lower||upper;
        value=table[nearest][c.sf-5]+10*Math.log10(c.bandwidth/nearest);
        method='bandwidth-scaled';
      }
    }
    // DS general specifications: boost off loses 1 dB LF / 0.5 dB HF.
    if(!c.boost) value+=hf?0.5:1;
    return { value, method, hf, crBaseline:c.cr!==1, boostAdjusted:!c.boost };
  }

  function calculate(input) {
    const c = {...defaults, ...input};
    const timing = calculateAirtime(c);
    const errors = timing.errors.concat(validateRadio(c)), warnings = [];
    if (errors.length) return {valid:false, errors, warnings, config:c};
    const {rate, ldro, bitsPerSymbol, symbolTime, chipTime, dataSymbols, toa} = timing;
    const bw = bandwidths.find(b => b.hz === c.bandwidth);
    const fine = c.sf <= 6, li = c.cr > 4;
    const chirpSlope = c.bandwidth / symbolTime, inverseChirpSlope = symbolTime / c.bandwidth;
    const ref=referenceSensitivity(c);
    const sensitivity=c.sensitivityMode==='custom'?c.customSensitivity:ref.value;
    const eirp=c.txPower+c.txGain-c.txLoss;
    const radioBudget=c.txPower-sensitivity;
    const maxPathLoss=eirp+c.rxGain-c.rxLoss-sensitivity;
    const designPathLoss=maxPathLoss-c.fadeMargin;
    const rxPower=eirp-c.pathLoss+c.rxGain-c.rxLoss;
    const margin=rxPower-sensitivity, duty=100*toa/c.interval;
    const segments=[];
    function segment(name,symbols,color,description,correction) {
      const duration=symbols*symbolTime-(correction||0);
      segments.push({name,symbols,duration,color,description});
    }
    segment('Preamble',c.preamble,'orange','Programmed upchirps');
    segment('Sync word',2,'gold','Two synchronization symbols');
    segment('SFD',2.25,'sand','Start-of-frame delimiter; driver correction: −1 chip',chipTime);
    if(fine) segment('Fine sync',2,'blue','Two extra symbols for native SF5 / SF6');
    const initial=Math.min(8,dataSymbols);
    segment(c.header==='explicit'?'Header + initial data':'Initial data',initial,'purple',
      c.header==='explicit'?'First coding block includes the explicit header and may also carry payload bits.':'No explicit PHY header. Initial coding region.');
    if(dataSymbols>initial) segment(li?'Interleaved data':'Payload blocks',dataSymbols-initial,'teal','Payload, optional CRC, FEC, and padding share the coded symbols.');
    let elapsed=0;
    segments.forEach(s=>{s.start=elapsed;elapsed+=s.duration;s.end=elapsed;});
    const recommendedPreamble=fine?12:8;
    if(c.preamble<recommendedPreamble) warnings.push('Preamble is below Semtech’s recommendation of '+recommendedPreamble+' symbols for SF'+c.sf+'.');
    if(li && c.payload<8) warnings.push('Long interleaver payloads below 8 bytes are rejected by RadioLib; verify your firmware/driver support.');
    if(c.ldro!=='auto' && ldro!==recommendedLdro(c.sf,c.bandwidth)) warnings.push('Manual LDRO differs from Semtech’s LR20xx recommendation. Reference sensitivity assumes the recommended setting.');
    if (timing.airtimeEstimated) {
      warnings.push('CR' + c.cr + ' airtime includes 8 extra information bits before FEC. RF measurements cover explicit CR8/CR9 and implicit CR9 at selected settings across SF7–SF10 with CRC on and LDRO off. Implicit CR8, LDRO on, CRC off, SF5/SF6, and very short packets including the implicit short-packet branch remain extrapolations.');
    }
    if(c.sensitivityMode==='reference' && ref.crBaseline) warnings.push('Sensitivity and link results use the published CR4/5 baseline, not a measured sensitivity for '+rate.name+'. No extra coding gain is assumed.');
    if(c.sensitivityMode==='reference' && ref.method!=='table') warnings.push('No matching sensitivity table row: '+ref.method+' sensitivity estimate using the nearest published bandwidth values.');
    if(c.sensitivityMode==='reference' && ref.hf) warnings.push('HF sensitivity uses the 2.45 GHz reference design table (or a labeled bandwidth estimate), not a frequency-calibrated measurement.');
    if(c.sensitivityMode==='reference' && c.payload!==64) warnings.push('LF sensitivity reference is measured with 64-byte packets at 1% PER; your packet length can change achieved PER. HF table text contains inconsistent 64B / 20B labels.');
    if(duty>c.dutyLimit) warnings.push('The selected start-to-start interval exceeds your duty-cycle target.');
    if(toa>c.interval) warnings.push('Packet airtime exceeds the start-to-start interval; this schedule is physically impossible.');
    return {...timing, warnings, config:c, bw, chirpSlope, inverseChirpSlope,
      symbolRate:1/symbolTime,chipRate:c.bandwidth,rawBitrate:c.sf/symbolTime,
      nominalBitrate:bitsPerSymbol/symbolTime*4/rate.denominator,
      efficiency:100*timing.payloadBitrate/(c.sf/symbolTime),
      fecOverhead:100*(rate.denominator/4-1),segments,reference:ref,sensitivity,
      eirp,radioBudget,maxPathLoss,designPathLoss,rxPower,margin,designMargin:margin-c.fadeMargin,
      thermalNoise:-174+10*Math.log10(c.bandwidth),duty,minInterval:toa*100/c.dutyLimit,
      minOffTime:toa*(100/c.dutyLimit-1),maxPacketsHour:3600*c.dutyLimit/100/toa,
      sensitivityBasis:c.sensitivityMode==='custom'?'User measurement':(ref.crBaseline?'CR4/5 baseline':ref.method==='table'?'Datasheet typical':'Estimated reference')};
  }
  root.LR2021=Object.freeze({bandwidths,codingRates,defaults,recommendedLdro,validate,calculateAirtime,calculate});
})(typeof window!=='undefined'?window:globalThis);
