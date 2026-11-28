# Security policy

HomeTwin handles photos and floor plans of people's homes. We take reports seriously.

## Reporting a vulnerability

**Do not open a public issue.** Use GitHub's private vulnerability reporting
("Security" tab → "Report a vulnerability") on this repository. Include:

- affected version/commit and component (web, api, worker, infra);
- reproduction steps or proof of concept;
- impact as you understand it.

We acknowledge reports within **3 working days**, give a first assessment within **10 working
days**, and aim to release a fix for high/critical issues within **30 days**. We coordinate the
disclosure date with you and credit you in the release notes unless you prefer otherwise.

Please act in good faith: test only against your own instance, do not access other people's data,
and do not degrade service for others. We will not pursue legal action for research done under
these rules.

## Supported versions

Until v1.0 only the latest minor release receives security fixes.

## Security design

See [docs/security/threat-model.md](docs/security/threat-model.md) and the ADRs in `docs/adr/`.
