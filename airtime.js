/* LR2021 packet airtime, adapted from Semtech's LR20xx driver.
 * See THIRD_PARTY_NOTICES.md for the Clear BSD license and docs/METHODS.md
 * for the Gen4 corrections and measurement coverage. */
(function (root) {
  'use strict';
  const bandwidths = [
    { hz:31250, code:2, name:'31.25' }, { hz:41670, code:10, name:'41.67' },
    { hz:62500, code:3, name:'62.5' }, { hz:83340, code:11, name:'83.34' },
    { hz:101562.5, code:12, name:'101.5625' }, { hz:125000, code:4, name:'125' },
    { hz:203125, code:13, name:'203.125' }, { hz:250000, code:5, name:'250' },
    { hz:406250, code:14, name:'406.25' }, { hz:500000, code:6, name:'500' },
    { hz:812500, code:15, name:'812.5', alias:'800' }, { hz:1000000, code:7, name:'1000' }
  ];
  const codingRates = [
    { code:1, ratio:'4/5', denominator:5, family:'Short interleaver', name:'4/5 · Short interleaver' },
    { code:2, ratio:'4/6', denominator:6, family:'Short interleaver', name:'4/6 · Short interleaver' },
    { code:3, ratio:'4/7', denominator:7, family:'Short interleaver', name:'4/7 · Short interleaver' },
    { code:4, ratio:'4/8', denominator:8, family:'Short interleaver', name:'4/8 · Short interleaver' },
    { code:5, ratio:'4/5', denominator:5, family:'Long interleaver', name:'4/5 · Long interleaver' },
    { code:6, ratio:'4/6', denominator:6, family:'Long interleaver', name:'4/6 · Long interleaver' },
    { code:7, ratio:'4/8', denominator:8, family:'Long interleaver', name:'4/8 · Long interleaver' },
    { code:8, ratio:'4/6', denominator:6, family:'Convolutional + long interleaver', name:'4/6 · Convolutional + LI (CR8)', estimated:true },
    { code:9, ratio:'4/8', denominator:8, family:'Convolutional + long interleaver', name:'4/8 · Convolutional + LI (CR9)', estimated:true }
  ];

  const packetDefaults = Object.freeze({
    sf: 7, bandwidth: 125000, cr: 1, payload: 32, preamble: 8,
    header: 'explicit', crc: true, ldro: 'auto'
  });

  function recommendedLdro(sf, bw) {
    return sf >= 11 && bw !== 500000 && bw !== 1000000 && !(bw === 250000 && sf === 11);
  }
  function checkRange(errors, c, key, min, max, integer = false) {
    const value = c[key];
    if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
      errors.push({field: key, message: key + ' must be ' + (integer ? 'a whole number ' : '') + 'between ' + min + ' and ' + max + '.'});
    }
  }

  function validatePacket(c) {
    const errors = [];
    checkRange(errors, c, 'sf', 5, 12, true);
    checkRange(errors, c, 'payload', 1, c.cr > 4 && c.crc ? 253 : 255, true);
    checkRange(errors, c, 'preamble', 1, 65535, true);
    if (!bandwidths.some(b => b.hz === c.bandwidth)) errors.push({field:'bandwidth',message:'Select a documented LR2021 LoRa bandwidth.'});
    if (!codingRates.some(r => r.code === c.cr)) errors.push({field:'cr',message:'Select coding rate CR1–CR9. CR0 is reserved in the datasheet.'});
    if (!['explicit','implicit'].includes(c.header)) errors.push({field:'header',message:'Choose explicit or implicit header.'});
    if (!['auto','on','off'].includes(c.ldro)) errors.push({field:'ldro',message:'Choose Auto, On, or Off for LDRO.'});
    if (typeof c.crc !== 'boolean') errors.push({field:'crc',message:'crc must be on or off.'});
    return errors;
  }

  // Standalone packet timing. BW is in Hz. Omitted packet settings use the UI defaults.
  function calculateAirtime(input) {
    const c = {...packetDefaults, ...input};
    const errors = validatePacket(c);
    if (errors.length) return {valid: false, errors};

    const rate = codingRates.find(r => r.code === c.cr);
    const fineSync = Number(c.sf <= 6);
    const ldro = c.ldro === 'auto' ? recommendedLdro(c.sf, c.bandwidth) : c.ldro === 'on';
    const bitsPerSymbol = c.sf - 2 * Number(ldro);
    const payloadBits = 8 * c.payload;
    const totalBits = payloadBits + (c.crc ? 16 : 0);
    const convolutional = c.cr === 8 || c.cr === 9;
    const convolutionalOverheadBits = convolutional ? 8 : 0;
    const denominator = rate.denominator;
    let headerPayloadBits = 0;
    let roundingBits = null;
    let codedPayloadBits, dataSymbols;

    if (c.cr <= 4) {
      headerPayloadBits = 4 * c.sf + 8 * fineSync - 8 - (c.header === 'explicit' ? 20 : 0);
      const remaining = Math.max(0, totalBits - headerPayloadBits);
      const blocks = Math.ceil(remaining / (4 * bitsPerSymbol));
      dataSymbols = 8 + denominator * blocks;
      codedPayloadBits = remaining * denominator / 4;
      roundingBits = blocks * 4 * bitsPerSymbol - remaining;
    } else if (c.header === 'explicit') {
      headerPayloadBits = 8 * Math.floor((4 * c.sf + 8 * fineSync - 28) / 8);
      // The initial block can carry the complete CRC, but cannot split it.
      if (headerPayloadBits > 8 * c.payload && headerPayloadBits < totalBits) {
        headerPayloadBits = 8 * c.payload;
      }
      const remaining = Math.max(0, totalBits - headerPayloadBits);
      codedPayloadBits = (remaining + convolutionalOverheadBits) * denominator / 4;
      dataSymbols = 8 + Math.ceil(codedPayloadBits / bitsPerSymbol);
    } else {
      const initialCapacity = c.sf - 2 + 2 * fineSync;
      codedPayloadBits = (totalBits + convolutionalOverheadBits) * denominator / 4;
      // Test the short-packet threshold with the convolutional bits already encoded.
      if (codedPayloadBits <= 7 * initialCapacity) {
        dataSymbols = Math.ceil(codedPayloadBits / initialCapacity);
      } else {
        dataSymbols = Math.ceil((codedPayloadBits + 8 * (bitsPerSymbol - initialCapacity)) / bitsPerSymbol);
      }
    }

    const chipsPerSymbol = 2 ** c.sf;
    const symbolTime = chipsPerSymbol / c.bandwidth;
    const chipTime = 1 / c.bandwidth;
    const preambleSymbols = c.preamble + 4.25 + 2 * fineSync;
    const packetChips = (preambleSymbols + dataSymbols) * chipsPerSymbol - 1;
    const toa = packetChips / c.bandwidth;
    const toaMs = (1000 * packetChips) / c.bandwidth;
    return {
      valid: true, errors, rate, ldro, bitsPerSymbol, symbolTime, chipTime,
      dataSymbols, preambleSymbols, totalSymbols: packetChips / chipsPerSymbol,
      preambleTime: (preambleSymbols * chipsPerSymbol - 1) / c.bandwidth,
      dataTime: dataSymbols * symbolTime, toa, toaMs, driverMs: Math.ceil(toaMs),
      payloadBits, payloadBitrate: payloadBits / toa, timePerPayloadBit: toa / payloadBits,
      headerPayloadBits, codedPayloadBits,
      roundingBits, convolutionalOverheadBits, airtimeEstimated: convolutional,
      airtimeModel: convolutional ? 'gen4-' + c.header + '-8bit' : 'semtech-interleaver'
    };
  }

  root.LR2021Airtime = Object.freeze({
    calculateAirtime, bandwidths, codingRates, packetDefaults, recommendedLdro,
    validatePacket, checkRange
  });
})(typeof window!=='undefined'?window:globalThis);
