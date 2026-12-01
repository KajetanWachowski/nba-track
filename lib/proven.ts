import { latestBacktest } from "./backtest";

/** Rynki, na których skalibrowany model był w ostatnim backteście lepszy od rynku (≥ 100 linii). */
export function provenMarkets(): (market: string) => boolean {
  const bt = latestBacktest();
  return (m: string) => {
    const s = bt?.byMarket?.[m];
    return !!s && s.n >= 100 && s.logLossCal < s.logLossMarket;
  };
}
