// DUST units (no WASM dependency, safe for the main bundle).
/** 1 tDUST = 10^15 SPECK (M06-A evidence: live nightDustRatio and the 25,000 tDUST cap for 5,000 tNIGHT). */
export const SPECK_PER_DUST = 1_000_000_000_000_000n
export const formatDust = (speck: bigint) => `${speck / SPECK_PER_DUST}.${(speck % SPECK_PER_DUST).toString().padStart(15, '0').slice(0, 3)} tDUST`
