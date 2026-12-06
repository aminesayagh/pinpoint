/** Browser and OS of the reviewer, e.g. "Chrome 142" and "Windows" (session metadata). */
export function environment() {
  const ua = (navigator as Navigator & { userAgentData?: NavigatorUAData }).userAgentData;
  const brand = ua?.brands.find((b) => !/Not.A.Brand|Chromium/i.test(b.brand)) ?? ua?.brands[0];
  return {
    browser: brand ? `${brand.brand} ${brand.version}` : undefined,
    operating_system: ua?.platform || undefined,
  };
}
interface NavigatorUAData {
  brands: { brand: string; version: string }[];
  platform: string;
}
