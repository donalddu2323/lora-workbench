# Methods, provenance, and limits

## Sources checked on 2026-11-01

1. [Semtech LR2021 product page](https://www.semtech.com/products/wireless-rf/lora-plus/lr2021). It links a rev2.2 datasheet and newer LoRa improvement note; the Salesforce document deliveries could not be retrieved. We do not describe those unavailable revisions as verified.
2. Semtech **DS.LR20xx rev2.1, 13 April 2026**, [distributor-hosted original PDF](https://mm.digikey.com/Volume0/opasdata/d220001/medias/docus/8924/600_62785538.LR20xxDatasheet_V2_1.pdf). Table 3-8: modulation limits; tables 3-17/3-18: sensitivity; chapter 9: LoRa packet handling and configuration.
3. Semtech **AN1200.102 rev1.0, October 2025**, [archived original PDF](https://npgo22.github.io/ALI2ProposalDocs/datasheets/LR2021/62236824.AN1200_102_LR2021_LoraPerformance_Rev1_0.pdf). Pages 7 and 11–12: sensitivity and CR8/CR9 coding enhancements.
4. [Semtech LR20xx LoRa driver](https://github.com/Lora-net/usp/blob/main/smtc_rac_lib/radio_drivers/lr20xx_driver/src/lr20xx_radio_lora.c) and [types](https://github.com/Lora-net/usp/blob/main/smtc_rac_lib/radio_drivers/lr20xx_driver/inc/lr20xx_radio_lora_types.h). Read directly from the public repository because the web index contained an older copy. Airtime calculations adapt `lr20xx_radio_lora_get_time_on_air_numerator` and recommended LDRO selection, with the differences below.

LR2021 RF measurements cover explicit and implicit headers. The correction is an empirical model.

## Bandwidth, coding, and validity

Use the actual datasheet bandwidth values: 31.25, 41.67, 62.5, 83.34, 101.5625, 125, 203.125, 250, 406.25, 500, 812.5, 1000 kHz. In particular, do not calculate 812.5 kHz as 800 or 812 kHz. The inspected driver rounds some bandwidth values (e.g. 203000, 406000, 812000 Hz). This app uses the datasheet values. RF frequencies below 434 MHz are limited to 500 kHz BW. The calculation supports the LR2021 LF path 150–960 MHz and HF path 1500–2500 MHz.

CR codes are distinct from FEC denominators:

| Code | FEC fraction | Interleaver / code |
| --- | --- | --- |
| 1, 2, 3, 4 | 4/5, 4/6, 4/7, 4/8 | Short interleaver |
| 5, 6, 7 | 4/5, 4/6, 4/8 | Long interleaver |
| 8, 9 | 4/6, 4/8 | Convolutional + long interleaver |

CR0 is reserved in datasheet table 9-4 and is not offered, even though a driver enum names it `NO_CR`. No nonexistent LI 4/7 option is added. CR8/CR9 are not interoperable with SX127x, SX128x, SX126x or LR11xx. Native SF6 needs a workaround for SX127x compatibility; this tool models native LR2021 framing only.

Payload is 1–255 bytes, except long interleaving with CRC enabled: maximum 253 bytes (table 3-17). The driver ecosystem has a further compatibility concern: RadioLib rejects LI payloads below 8 bytes; these remain calculable with a prominent firmware-support note rather than being presented as universally supported.

## Symbol and bitrate equations

All internal durations are seconds; bandwidth is Hz.

```
Tchip = 1 / BW
Tsym  = 2^SF / BW
Rsym  = BW / 2^SF
chirp slope magnitude = BW / Tsym = BW² / 2^SF  [Hz/s]
inverse chirp slope = Tsym / BW = 2^SF / BW²    [s/Hz]
raw modulation rate = SF × Rsym
effective modulation bits/symbol = SF − 2 × LDRO
nominal information bitrate = (SF − 2 × LDRO) × Rsym × FEC fraction
packet payload throughput = 8 × payload_bytes / packet_ToA
FEC overhead relative to uncoded bits = 100 × (1 / FEC_fraction − 1)
```

Nominal bitrate excludes header, preamble, CRC, padding, acknowledgments, retries, and gaps. Payload throughput includes the complete packet airtime, but no gaps, ACKs, or retries. The useful information per symbol is an average; block padding changes effective packet throughput.

The symbol-time card displays chirp slope magnitude in kHz/ms (Hz/s divided by 10⁶); its tooltip gives the inverse slope in µs/kHz (s/Hz multiplied by 10⁹). Exported `chirpSlope` and `inverseChirpSlope` use Hz/s and s/Hz respectively. Upchirps and downchirps have opposite signs with this same magnitude.

Auto LDRO follows Semtech's LR20xx recommendations, not a generic 16 ms symbol-time rule: off for SF5–10; for SF11/SF12 off at 500/1000 kHz; off at SF11/250 kHz; on for the other SF11/SF12 settings, including 203.125/406.25/812.5 kHz. Manual overrides remain calculable and show a mismatch note.

## Packet airtime

Let `F = 1` for SF5/SF6, otherwise 0; `Q = SF − 2×LDRO`; `B = 8×(payload + CRCbytes)`; `D` be the actual FEC denominator (5, 6, 7, or 8).

For **short interleaving**:

```
initial information capacity H = 4×SF + 8×F − 8 − (explicit ? 20 : 0)
remaining information bits U = max(0, B − H)
data symbols = 8 + ceil(U / (4×Q)) × D
```

For **long interleaving, explicit header**:

```
H = floor((4×SF + 8×F − 28) / 8) × 8
if H < B and H > 8×payload: H = 8×payload
extra convolutional input bits K = 8 for CR8/CR9, otherwise 0
data symbols = 8 + ceil((max(0, B − H) + K) × D / (4×Q))
```

For **long interleaving, implicit header**, let `S = SF − 2 + 2×F` and `C = (B + K)×D/4`, where `K` is 8 for CR8/CR9 and 0 otherwise:

```
if C <= 7×S: data symbols = ceil(C / S)
else: data symbols = ceil((8×Q + C − 8×S) / Q)
```

Total:

```
sync/preamble symbol periods = programmed_preamble + 4.25 + 2×F
ToA = (sync/preamble symbol periods + data symbols) × Tsym − Tchip
```

The minus-one-chip correction matches Semtech's helper. For example SF7/BW125/16B/CR4/5/8 preamble/explicit/CRC: 51.448 ms (the generic textbook formula gives 51.456 ms). SF5/SF6 include two additional fine-sync symbols and use their native initial-block capacities. Recommended programmed preamble: 12 symbols for SF5/SF6, 8 otherwise; smaller values show a note.

The physical timeline separates programmed preamble, two sync symbols, SFD (2.25 symbol periods less the chip correction), optional fine sync, the initial coding block, and remaining coded data. It does **not** pretend that payload CRC or PHY header occupy independent uninterrupted symbol ranges. FEC/interleaving and initial-block payload sharing prevent that interpretation.

### Gen4 convolutional correction and validation limits

The examined USP helper uses register-derived denominators 8 and 9 for CR8 and CR9. The calculator uses their FEC denominators 6 and 8. Both header modes add eight uncoded bits before FEC expansion. Explicit mode adds the bits after initial-block allocation and clamping. Implicit mode includes them in the short-packet threshold and in both symbol-count branches.

At SF7, convolutional 4/6 with an 8-byte payload adds one symbol over LI 4/6. Convolutional 4/8 with 40 bytes adds three over LI 4/8. The additional symbol count depends on rounding.

| SF | Payload | Convolutional CR | Data symbols | Nominal airtime | Airtime including −1 chip |
| --- | ---: | --- | ---: | ---: | ---: |
| 7 | 8 B | 4/6 (CR8) | 27 | 40.192 ms | 40.184 ms |
| 7 | 20 B | 4/6 (CR8) | 48 | 61.696 ms | 61.688 ms |
| 7 | 20 B | 4/8 (CR9) | 61 | 75.008 ms | 75.000 ms |
| 7 | 40 B | 4/8 (CR9) | 107 | 122.112 ms | 122.104 ms |
| 9 | 9 B | 4/6 (CR8) | 23 | 144.384 ms | 144.376 ms |
| 9 | 12 B | 4/8 (CR9) | 33 | 185.344 ms | 185.336 ms |

All rows use BW125, programmed preamble 8, explicit header, CRC on, and LDRO off. The shared chat's nominal figures omit the driver's −1-chip correction; the calculator keeps that existing correction (8 µs at BW125). UI, comparisons, scheduling, and export all use the corrected symbol count without rounding the displayed airtime to the driver's integer-millisecond API result.

The supplied measurements also cover CR9 implicit and explicit packets at SF8/BW125, SF9/BW83.34, and SF10/BW250 with CRC on and LDRO off. At SF10/BW250, PL23 and preamble 8, both measured airtimes match the model: 230.396 ms implicit and 246.780 ms explicit. All CR8/CR9 values retain the estimate marker. Implicit CR8, LDRO on, CRC off, SF5/SF6, very short packets, and the short implicit branch still need RF validation.

For normal CR1 at the same SF10/BW250 settings, the formula gives 185.340 ms in both header modes. The implicit measurement agrees. The explicit measurement was 205.820 ms, five symbols longer. This discrepancy remains unresolved.

Use `LR2021.calculateAirtime({sf, bandwidth, cr, payload, preamble, header, crc, ldro})` for parameter sweeps. Bandwidth is in Hz, payload is in bytes, and omitted fields use the calculator defaults. Invalid packet inputs return `valid: false` and `errors`. The main calculator, chart, and exports use the same result. `toa` is seconds, `toaMs` is fractional milliseconds, and `driverMs` is milliseconds rounded up from the corrected chip count. `payloadBitrate` uses actual application bytes and the fractional airtime. `convolutionalOverheadBits` is 8 for either convolutional mode. `airtimeModel` identifies `gen4-explicit-8bit`, `gen4-implicit-8bit`, or `semtech-interleaver`.

## Sensitivity

LF table 3-17 supplies SF5–12 values at nominal 31, 62, 125, 200, 250, 400, 500, 800, and 1000 kHz. The nominal 200/400/800 rows map to actual BW codes 203.125/406.25/812.5 kHz. HF table 3-18 supplies matching rows at 203.125, 406.25, 500, 812.5, and 1000 kHz used here. Missing bandwidths between table rows interpolate linearly in log bandwidth; HF below 203.125 kHz scales from its published 203.125 kHz row using `10log10(BW/BWreference)`. These are marked **estimated**, not table measurements.

Published rows are CR4/5 typical values with boosted RX (G13, rx_boost=7), reference-design matching, 25°C, 3.3V, and approximately 868/915 MHz LF or 2.45 GHz HF. LF is labeled 64-byte payload, 1% PER. HF's introductory text inconsistently refers to both 64B and 20 bytes; the app does not resolve that ambiguity by inventing a condition. Values are not adjusted for payload length or arbitrary carrier frequency. Disabling RX boost adds the documented typical loss: +1 dB LF, +0.5 dB HF; this adjustment is labeled.

Other coding modes retain the CR4/5 sensitivity baseline with a visible label. No arbitrary “coding gain” is added. Custom mode uses the entered sensitivity directly, without adding RX boost adjustments; the user measurement should already reflect the actual receiver setup. Sensitivity-derived results retain this same provenance in the screen, comparison table, and JSON export.

Thermal noise is `−174 + 10log10(BW)` dBm, approximately 290 K, excluding receiver noise figure and interference. This is **not** itself a receiver sensitivity model. AN1200.102 gives the fuller relationship `sensitivity = −174 + NF + 10log10(BW) + required_SNR`; those device/condition-specific quantities are not guessed for unsupported coding modes.

## Link and schedule calculations

```
EIRP = conducted_TX + TX_antenna_gain − TX_cable_loss
radio link budget = conducted_TX − sensitivity
maximum propagation path loss = EIRP + RX_antenna_gain − RX_cable_loss − sensitivity
design path loss allowance = maximum propagation path loss − fade_margin
received power = EIRP − assumed_path_loss + RX_antenna_gain − RX_cable_loss
link margin = received power − sensitivity
margin after reserve = link margin − fade_margin

actual duty % = 100 × ToA / start_to_start_interval
minimum start_to_start_interval = ToA × 100 / target_duty_percent
minimum off-time = minimum interval − ToA
packets/hour = 3600 / minimum interval
```

These are one-direction link calculations. Duty cycle is a configurable engineering target, not a regulatory assessment. No distance or terrain model, MAC timing, or hardware programming is implied.

