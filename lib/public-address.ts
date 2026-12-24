import { lookup, type LookupAddress, type LookupOptions } from 'node:dns';
import { get } from 'node:https';
import { BlockList, isIPv4 } from 'node:net';
import { Readable } from 'node:stream';

const closed = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]
] as const) closed.addSubnet(address, bits, 'ipv4');

/** True for an address on the open internet. For IPv6 that is 2000::/3, without examples and the ranges that wrap an IPv4 address. */
export function isPublicAddress(address: string) {
  if (isIPv4(address)) return !closed.check(address, 'ipv4');
  return /^[23][0-9a-f]{3}:/i.test(address) && !/^(2002:|2001:(0{0,4}|0?db8):)/i.test(address);
}

type Found = (error: Error | null, address: string | LookupAddress[], family?: number) => void;

/** The connection uses exactly the addresses checked here, so a name can't pass the check and then lead somewhere private. */
export function publicLookup(hostname: string, options: LookupOptions, done: Found) {
  lookup(hostname, options, (error, address: string | LookupAddress[], family) => {
    const all = Array.isArray(address) ? address.map((item) => item.address) : [address];
    if (!error && !(all.length && all.every(isPublicAddress))) return done(new Error('That address is not public.'), address, family);
    done(error, address, family);
  });
}

/** One https request without following redirects, only ever to a public address. */
export function fetchPublic(url: string) {
  return new Promise<Response>((resolve, reject) => {
    const request = get(url, { lookup: publicLookup as never, timeout: 20000 }, (message) => {
      const status = message.statusCode || 502;
      const headers = new Headers();
      for (const name of ['content-type', 'content-length', 'location']) {
        const value = message.headers[name];
        if (typeof value === 'string') headers.set(name, value);
      }
      if (status === 200) return resolve(new Response(Readable.toWeb(message) as ReadableStream, { status, headers }));
      message.destroy();
      resolve(new Response(null, { status: status >= 300 && status < 600 ? status : 502, headers }));
    });
    request.on('timeout', () => request.destroy(new Error('The file took too long.')));
    request.on('error', reject);
  });
}
