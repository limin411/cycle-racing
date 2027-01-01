/**
 * LAN discovery, CLI/env configuration and QR helpers (02 §3.1).
 *
 * Selects physical RFC1918 IPv4 candidates while excluding loopback, virtual
 * adapters (utun/bridge/docker/awdl/llw/veth/tun/tap/ipsec/...), link-local
 * addresses and macOS proxy TUN ranges (198.18.0.0/15).
 */

import os from 'node:os';

import QRCode from 'qrcode';

export const DEFAULT_PORT = 3000;

export interface LanCandidate {
  name: string;
  address: string;
  priority: number;
}

export interface LanConfig {
  host?: string;
  port: number;
  publicUrl?: string;
}

export interface LanInfo {
  port: number;
  lanUrl: string;
  candidates: LanCandidate[];
  urls: string[];
  notice: string;
  qrDataUrl: string;
  qrAscii: string;
}

export interface GetLanInfoOptions {
  port: number;
  host?: string;
  publicUrl?: string;
  interfaces?: NodeJS.Dict<os.NetworkInterfaceInfo[]>;
}

const EXCLUDED_INTERFACE_PREFIXES = [
  'lo',
  'utun',
  'bridge',
  'docker',
  'awdl',
  'llw',
  'veth',
  'tun',
  'tap',
  'ipsec',
  'gif',
  'stf',
  'anpi',
];

const PREFERRED_INTERFACE_RE = /^(en\d+|eth\d+|wlan\d+|wl\w+|wi-?fi)/i;

function parseIPv4(address: string): number[] | null {
  const parts = address.split('.').map((part) => Number(part));
  if (parts.length !== 4) return null;
  if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return parts;
}

/** True for RFC1918 private IPv4 ranges (10/8, 192.168/16, 172.16-31/12). */
export function isPrivateIPv4(address: string): boolean {
  const parts = parseIPv4(address);
  if (!parts) return false;
  const [a, b] = parts;
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** macOS / proxy TUN benchmark range 198.18.0.0/15. */
export function isProxyTunRange(address: string): boolean {
  const parts = parseIPv4(address);
  if (!parts) return false;
  return parts[0] === 198 && (parts[1] === 18 || parts[1] === 19);
}

function isLoopback(address: string): boolean {
  return address.startsWith('127.') || address === '0.0.0.0';
}

function isLinkLocal(address: string): boolean {
  return address.startsWith('169.254.');
}

function isExcludedInterfaceName(name: string): boolean {
  const lower = name.toLowerCase();
  return EXCLUDED_INTERFACE_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function isIPv4Family(family: string | number): boolean {
  return family === 'IPv4' || family === 4;
}

/**
 * Select LAN candidate IPv4 addresses ordered best-first:
 * private physical interfaces (en0/eth0/wlan0 style) -> private other interfaces ->
 * public physical -> public other. Virtual/loopback/link-local/proxy ranges are
 * always excluded.
 */
export function selectLanCandidates(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): LanCandidate[] {
  const candidates: LanCandidate[] = [];
  for (const [name, infos] of Object.entries(interfaces)) {
    if (!infos || isExcludedInterfaceName(name)) continue;
    const physicalPreferred = PREFERRED_INTERFACE_RE.test(name);
    for (const info of infos) {
      if (!info || info.internal) continue;
      if (!isIPv4Family(info.family)) continue;
      const address = info.address;
      if (!parseIPv4(address)) continue;
      if (isLoopback(address) || isLinkLocal(address) || isProxyTunRange(address)) continue;
      const priv = isPrivateIPv4(address);
      const priority = (priv ? 0 : 10) + (physicalPreferred ? 0 : 1);
      candidates.push({ name, address, priority });
    }
  }
  candidates.sort(
    (a, b) =>
      a.priority - b.priority ||
      a.name.localeCompare(b.name) ||
      a.address.localeCompare(b.address),
  );
  return candidates;
}

function normalizeHost(host: string | undefined): string | undefined {
  if (!host) return undefined;
  const trimmed = host.trim();
  if (!trimmed || trimmed === '0.0.0.0' || trimmed === '::') return undefined;
  return trimmed;
}

function parsePort(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return fallback;
  return parsed;
}

function normalizePublicUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return trimmed;
  } catch {
    return undefined;
  }
}

/** Resolve `--host`/`--port`/`--public-url` CLI flags with HOST/PORT/PUBLIC_URL env fallbacks. */
export function parseLanConfig(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): LanConfig {
  let hostArg: string | undefined;
  let portArg: string | undefined;
  let publicUrlArg: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--host') {
      hostArg = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--host=')) {
      hostArg = arg.slice('--host='.length);
    } else if (arg === '--port') {
      portArg = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--port=')) {
      portArg = arg.slice('--port='.length);
    } else if (arg === '--public-url') {
      publicUrlArg = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--public-url=')) {
      publicUrlArg = arg.slice('--public-url='.length);
    }
  }
  const host = normalizeHost(hostArg ?? env.HOST);
  const port = parsePort(portArg ?? env.PORT, DEFAULT_PORT);
  const publicUrl = normalizePublicUrl(publicUrlArg ?? env.PUBLIC_URL);
  return { host, port, publicUrl };
}

/** AP isolation + firewall troubleshooting notice shown in terminal and LAN API. */
export function buildLanNotice(port: number): string {
  return (
    `If phones cannot open the page, connect to the same Wi-Fi, disable router "AP isolation", ` +
    `and allow TCP port ${port} in your firewall.`
  );
}

export async function renderAsciiQr(text: string): Promise<string> {
  return QRCode.toString(text, { type: 'terminal', small: true });
}

export async function renderQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, { type: 'image/png', margin: 1, width: 256 });
}

/** Discover LAN URLs + render QR codes + notice for the given port. */
export async function getLanInfo(options: GetLanInfoOptions): Promise<LanInfo> {
  const { port } = options;
  const host = normalizeHost(options.host);
  const discovered = selectLanCandidates(options.interfaces ?? os.networkInterfaces());
  let candidates = discovered;
  if (host) {
    const exists = discovered.some((c) => c.address === host);
    candidates = exists
      ? discovered
      : [{ name: 'override', address: host, priority: -1 }, ...discovered];
  }
  const primary = host ?? candidates[0]?.address;
  const publicUrl = normalizePublicUrl(options.publicUrl);
  const lanUrl = publicUrl ?? (primary ? `http://${primary}:${port}` : `http://localhost:${port}`);
  const urls = candidates.map((c) => `http://${c.address}:${port}`);
  const [qrDataUrl, qrAscii] = await Promise.all([
    renderQrDataUrl(lanUrl),
    renderAsciiQr(lanUrl),
  ]);
  return {
    port,
    lanUrl,
    candidates,
    urls,
    notice: buildLanNotice(port),
    qrDataUrl,
    qrAscii,
  };
}
