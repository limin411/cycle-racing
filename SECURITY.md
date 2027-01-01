# Security Policy

## Scope & Trust Model

**Cycle Racing** is designed as a **local-area-network (LAN) party game** running over plain HTTP and WebSocket (`ws://`) on a trusted home or event Wi-Fi network. It is **not** hardened for direct exposure to the public internet without placing it behind a TLS-terminating reverse proxy (e.g. Caddy, Nginx, or Traefik) and applying appropriate rate limits and firewall rules.

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `0.1.x` | Yes |

## Reporting a Vulnerability

If you discover a security issue (such as path traversal in static serving, WebSocket crash / DoS, or XSS in lobby nicknames/UI rendering):

1. Please **do not** disclose it in a public issue before a fix is available.
2. Report it privately using GitHub's **Security Advisories** ("Report a vulnerability") on this repository.
3. Include reproduction steps, affected version/commit, and any suggested mitigation.

We aim to acknowledge reports within 7 days and coordinate a fix before public disclosure.
