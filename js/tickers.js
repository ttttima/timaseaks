// Built-in ticker list for instant suggestions. Crypto entries carry their CoinGecko id.
// Any other coin is found through live CoinGecko search as you type.

const TICKERS = [
  // Stocks
  ['AAPL', 'Apple'], ['MSFT', 'Microsoft'], ['NVDA', 'NVIDIA'], ['GOOGL', 'Alphabet Class A'], ['GOOG', 'Alphabet Class C'],
  ['AMZN', 'Amazon'], ['META', 'Meta Platforms'], ['TSLA', 'Tesla'], ['BRK.B', 'Berkshire Hathaway'], ['AVGO', 'Broadcom'],
  ['JPM', 'JPMorgan Chase'], ['V', 'Visa'], ['MA', 'Mastercard'], ['UNH', 'UnitedHealth'], ['XOM', 'Exxon Mobil'],
  ['JNJ', 'Johnson & Johnson'], ['WMT', 'Walmart'], ['PG', 'Procter & Gamble'], ['LLY', 'Eli Lilly'], ['HD', 'Home Depot'],
  ['COST', 'Costco'], ['ORCL', 'Oracle'], ['NFLX', 'Netflix'], ['AMD', 'Advanced Micro Devices'], ['CRM', 'Salesforce'],
  ['ADBE', 'Adobe'], ['INTC', 'Intel'], ['QCOM', 'Qualcomm'], ['CSCO', 'Cisco'], ['PEP', 'PepsiCo'], ['KO', 'Coca-Cola'],
  ['DIS', 'Walt Disney'], ['NKE', 'Nike'], ['MCD', "McDonald's"], ['BA', 'Boeing'], ['CAT', 'Caterpillar'],
  ['GS', 'Goldman Sachs'], ['BAC', 'Bank of America'], ['PYPL', 'PayPal'], ['SHOP', 'Shopify'], ['UBER', 'Uber'],
  ['ABNB', 'Airbnb'], ['PLTR', 'Palantir'], ['COIN', 'Coinbase'], ['MSTR', 'MicroStrategy'], ['SNOW', 'Snowflake'],
  ['ARM', 'Arm Holdings'], ['TSM', 'Taiwan Semiconductor'], ['ASML', 'ASML Holding'], ['BABA', 'Alibaba'],
  ['SONY', 'Sony'], ['SPOT', 'Spotify'], ['RIVN', 'Rivian'], ['F', 'Ford'], ['GM', 'General Motors'], ['T', 'AT&T'],
  ['VZ', 'Verizon'], ['PFE', 'Pfizer'], ['MRK', 'Merck'], ['ABBV', 'AbbVie'], ['CVX', 'Chevron'], ['SBUX', 'Starbucks'],
].map(([symbol, name]) => ({ symbol, name, class: 'stock' })).concat([
  // ETFs
  ['SPY', 'SPDR S&P 500 ETF'], ['VOO', 'Vanguard S&P 500 ETF'], ['IVV', 'iShares Core S&P 500 ETF'],
  ['QQQ', 'Invesco QQQ (Nasdaq-100)'], ['VTI', 'Vanguard Total Market ETF'], ['DIA', 'SPDR Dow Jones ETF'],
  ['IWM', 'iShares Russell 2000 ETF'], ['VEA', 'Vanguard Developed Markets ETF'], ['VWO', 'Vanguard Emerging Markets ETF'],
  ['VXUS', 'Vanguard Total International ETF'], ['EFA', 'iShares MSCI EAFE ETF'], ['GLD', 'SPDR Gold Shares'],
  ['SLV', 'iShares Silver Trust'], ['TLT', 'iShares 20+ Year Treasury ETF'], ['BND', 'Vanguard Total Bond ETF'],
  ['AGG', 'iShares Core US Aggregate Bond ETF'], ['XLK', 'Technology Select Sector SPDR'], ['XLF', 'Financial Select Sector SPDR'],
  ['XLE', 'Energy Select Sector SPDR'], ['XLV', 'Health Care Select Sector SPDR'], ['SMH', 'VanEck Semiconductor ETF'],
  ['SOXX', 'iShares Semiconductor ETF'], ['ARKK', 'ARK Innovation ETF'], ['SCHD', 'Schwab US Dividend Equity ETF'],
  ['VIG', 'Vanguard Dividend Appreciation ETF'], ['VNQ', 'Vanguard Real Estate ETF'], ['IBIT', 'iShares Bitcoin Trust'],
  ['FBTC', 'Fidelity Wise Origin Bitcoin Fund'], ['ETHA', 'iShares Ethereum Trust'], ['URA', 'Global X Uranium ETF'],
].map(([symbol, name]) => ({ symbol, name, class: 'etf' }))).concat([
  // Crypto: symbol, name, CoinGecko id
  ['BTC', 'Bitcoin', 'bitcoin'], ['ETH', 'Ethereum', 'ethereum'], ['SOL', 'Solana', 'solana'], ['XRP', 'XRP', 'ripple'],
  ['BNB', 'BNB', 'binancecoin'], ['DOGE', 'Dogecoin', 'dogecoin'], ['ADA', 'Cardano', 'cardano'], ['TRX', 'TRON', 'tron'],
  ['TON', 'Toncoin', 'the-open-network'], ['AVAX', 'Avalanche', 'avalanche-2'], ['SHIB', 'Shiba Inu', 'shiba-inu'],
  ['DOT', 'Polkadot', 'polkadot'], ['LINK', 'Chainlink', 'chainlink'], ['LTC', 'Litecoin', 'litecoin'],
  ['BCH', 'Bitcoin Cash', 'bitcoin-cash'], ['XLM', 'Stellar', 'stellar'], ['UNI', 'Uniswap', 'uniswap'],
  ['ATOM', 'Cosmos Hub', 'cosmos'], ['NEAR', 'NEAR Protocol', 'near'], ['APT', 'Aptos', 'aptos'], ['SUI', 'Sui', 'sui'],
  ['ARB', 'Arbitrum', 'arbitrum'], ['OP', 'Optimism', 'optimism'], ['PEPE', 'Pepe', 'pepe'], ['HBAR', 'Hedera', 'hedera-hashgraph'],
  ['ICP', 'Internet Computer', 'internet-computer'], ['FIL', 'Filecoin', 'filecoin'], ['AAVE', 'Aave', 'aave'],
  ['RNDR', 'Render', 'render-token'], ['INJ', 'Injective', 'injective-protocol'], ['XMR', 'Monero', 'monero'],
  ['ETC', 'Ethereum Classic', 'ethereum-classic'], ['MATIC', 'Polygon', 'matic-network'],
].map(([symbol, name, id]) => ({ symbol, name, id, class: 'crypto' })));

// Rank: exact symbol, symbol prefix, name word prefix, then anywhere in the name.
function matchTickers(query, assetClass, limit = 8) {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  const scored = [];
  for (const t of TICKERS) {
    if (assetClass !== 'all' && t.class !== assetClass) continue;
    const name = t.name.toUpperCase();
    let rank = -1;
    if (t.symbol === q) rank = 0;
    else if (t.symbol.startsWith(q)) rank = 1;
    else if (name.split(/[\s(]+/).some(w => w.startsWith(q))) rank = 2;
    else if (name.includes(q)) rank = 3;
    if (rank >= 0) scored.push({ t, rank });
  }
  scored.sort((a, b) => a.rank - b.rank || a.t.symbol.length - b.t.symbol.length || a.t.symbol.localeCompare(b.t.symbol));
  return scored.slice(0, limit).map(x => x.t);
}

// Live coin search for anything not in the list.
const coinSearchCache = {};
async function searchCoins(query) {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  if (coinSearchCache[q]) return coinSearchCache[q];
  const res = await fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error('CoinGecko search ' + res.status);
  const json = await res.json();
  // Only coins with a market-cap rank, biggest first, so obscure tokens stay out.
  const ranked = (json.coins || []).filter(c => c.market_cap_rank).sort((a, b) => a.market_cap_rank - b.market_cap_rank);
  const out = ranked.slice(0, 6).map(c => ({
    symbol: c.symbol.toUpperCase(), name: c.name, id: c.id, class: 'crypto', rank: c.market_cap_rank,
  }));
  coinSearchCache[q] = out;
  return out;
}
