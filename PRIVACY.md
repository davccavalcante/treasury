# Privacy Notice, Treasury

This notice describes what data `@takk/treasury` processes when you install
and run it. Treasury is an npm library that runs entirely inside your own
process and infrastructure. The author (David C Cavalcante) hosts no service,
sees no traffic, and collects no telemetry.

Last updated: **2026-07-01**.

---

## 1. What Treasury is, and isn't

Treasury is a library you install and run in your own environment. There is
**no Treasury cloud**, no account, no sign-up. The author does not host any
endpoint that your installation talks to. Treasury itself makes **no outbound
network calls**: it is deterministic cost governance over the inputs you pass,
forecasting model cost, enforcing USD budgets, and planning prefix-cache reuse.
It never fetches prices, never sends telemetry, and never phones home. All
computation is local.

---

## 2. Data Treasury processes (in your process)

### 2.1 Plans, price tables, and forecasts (in memory)

You pass a plan (an arrangement of model calls, token estimates, budgets, and a
price table) and call the forecasting, budget, prefix-cache, or cascade
functions. Treasury holds in process memory only the descriptors you supply and
the result it builds (the cost forecast, the budget authorization or veto, the
prefix-cache decision, the cascade plan). It holds no credentials and no
secrets, because it needs none.

### 2.2 What crosses the wire

Nothing. Treasury makes no network calls of its own. It fetches no prices,
sends no analytics, and transmits no results anywhere. Every number stays in
your process unless you choose to write it to disk yourself.

### 2.3 In-memory state (default)

By default the computation lives only in process memory and is discarded on
exit. Any result you keep is a plain value you hold or serialize yourself,
entirely under your control.

### 2.4 File loaders (only if you use the node entry)

If you use the loaders from `@takk/treasury/node`, Treasury reads the JSON
files you point it at: a plan, a price table, or a saved forecast. It writes a
result to disk only when you ask it to. The files hold only the data you chose
to persist.

**No secrets.** The records Treasury processes contain no API keys and no
credentials, because it needs none. A saved result contains only the figures
you chose to persist; treat it according to your own threat model, a typical
project simply adds it to `.gitignore`.

---

## 3. Data Treasury does NOT collect

- **No telemetry to the author.** Treasury makes zero outbound network calls.
  Nothing leaves your process.
- **No price fetching.** Treasury never contacts a provider pricing endpoint.
  You supply the price table.
- **No credentials.** Treasury needs and stores no keys.
- **No analytics.** No usage statistics, no error reporting, no fingerprinting.
- **No third-party SDK that phones home.** Treasury has zero required runtime
  dependencies and bundles no third-party code.

---

## 4. GDPR, LGPD, and EU AI Act posture

Treasury runs on infrastructure you control, which is precisely the property
that lets it serve operators a closed, region-locked endpoint cannot. It holds
only the plans and price tables you pass and the forecasts and plans it builds,
all **your** data under **your** control. Any personal or financial data inside
your inputs is governed by your own privacy program: Treasury neither persists
nor transmits it.

For operators in scope of **GDPR**, **LGPD**, or the **EU AI Act**:

- **Sovereignty**: the computation runs in your process, on your
  infrastructure; no third party sits in the middle.
- **Minimisation**: Treasury holds only what you pass and no credentials.
- **Right to erasure**: discard the in-memory state or delete the saved result
  files to remove all retained state.
- **Portability**: a saved result is plain JSON, portable by construction.

If your inputs contain personal or financial data, that data is governed by
your own privacy program, not by Treasury.

---

## 5. Security disclosure

See [`SECURITY.md`](./SECURITY.md) for vulnerability reports and the threat
model. The author can be reached at **davcavalcante@proton.me** (preferred) or
**say@takk.ag** (Takk relay) with the `[SECURITY]` prefix.

---

## 6. Children

Treasury is developer infrastructure with no user-facing surface and no
features directed at children. It is not intended for direct use by children
under 13.

---

## 7. Changes to this notice

This file is versioned in git alongside the code. Material changes are announced
in [`CHANGELOG.md`](./CHANGELOG.md) and in the next release notes on GitHub.

---

## 8. Contact

- General (author): **davcavalcante@proton.me**
- Takk relay: **say@takk.ag**
- LinkedIn: <https://linkedin.com/in/hellodav>
- Security: **davcavalcante@proton.me** (or **say@takk.ag**) with the
  `[SECURITY]` prefix (see [`SECURITY.md`](./SECURITY.md)).
