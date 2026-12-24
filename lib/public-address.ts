import { lookup } from 'node:dns/promises';
import { BlockList, isIPv4 } from 'node:net';

const closed = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]
] as const) closed.addSubnet(address, bits, 'ipv4');

/** True for an address on the open internet. For IPv6 that is 2000::/3, without the ranges that wrap an IPv4 address. */
export function isPublicAddress(address: string) {
  if (isIPv4(address)) return !closed.check(address, 'ipv4');
  return /^[23][0-9a-f]{3}:/i.test(address) && !/^(2002:|2001:0{0,4}:)/i.test(address);
}

/** A public-looking name can still point into a private network, so look at where it really leads. */
export async function leadsToPublicAddress(hostname: string) {
  const found = await lookup(hostname, { all: true });
  return found.length > 0 && found.every(({ address }) => isPublicAddress(address));
}
