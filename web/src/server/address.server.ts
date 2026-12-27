// Where devices open Nocha. Apart from access.server.ts, as pushes need it too. Server only.
import { bundled } from './tailscale.server'

/** nocha.toml's hosts: names of your own for Nocha (the computer's own Tailscale serving it, say). */
const HOSTS = (process.env.NOCHA_HOSTS ?? '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter((h) => h.endsWith('.ts.net'))

/** The address devices use: the shipped Tailscale's name, else one of your own (nocha.toml's hosts). */
export function address(b = bundled()) {
  if (b.dnsName) return `https://${b.dnsName}`
  return HOSTS[0] ? `https://${HOSTS[0]}` : null
}
