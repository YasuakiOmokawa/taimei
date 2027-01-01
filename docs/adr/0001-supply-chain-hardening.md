# ADR-0001: npm サプライチェーン攻撃への hardening

- **Status**: Accepted (2026-05-16)

## Context

npm の悪性 version は公開から 4〜6 時間で取り下げられることが多い (axios、Solana web3.js、ua-parser-js、TanStack Mini Shai-Hulud)。その間に lockfile を更新すると、`postinstall` で任意の code が実行される。GitHub Actions の action の改ざんも、同じく CI で任意の code を実行できる。

## Decision

次の対策を重ねる。

| 守る対象 | 対策 | 置き場 |
|---|---|---|
| 公開直後の version | 公開から 7 日未満の version は install しない (`minimumReleaseAge`) | `bunfig.toml` |
| action の改ざん | action は commit SHA で固定する | `.github/workflows/`・`.github/actions/` |
| 固定した後の追従 | Dependabot が bun と github-actions を週次で上げる (cooldown は 7 日) | `.github/dependabot.yml` |
| 既知の脆弱性 | CI で `bun audit --audit-level=high` を流す | `scripts/checks.ts` の `audit` |
| CI で止まらない脆弱性 (high 未満と、CI が走らない間に公開されたもの) | 毎日 `bun audit --json` を流し、全件を label `dependency-advisories` の issue に載せ、増えた分を comment で知らせる。Dependabot alerts は、GitHub の dependency graph が `bun.lock` を読まないので使わない | `.github/workflows/dependency-advisories.yml` |
| install の時の script | `bun install` に `--ignore-scripts` を付ける。CI と deploy の install は 1 か所だけに書く | `.github/actions/setup/action.yml` |
| script を実行してよい package | `trustedDependencies` は空にする | `package.json` |
| 推移的な依存 | 脆弱性のある version は `overrides` で上げる | `package.json` |

例外は次の 2 つに限る。

- 7 日待たない package (`minimumReleaseAgeExcludes`): taimei-auth が公開する `@taimei-code/auth-client` と `@taimei-code/auth-client-non-production` は常に外し、Dependabot の cooldown からも外す。ほかの package は、high 以上の修正版が 7 日たっていないために CI が通らず、公式の package である時だけ足し、7 日たったら戻す
- `bun audit --ignore`: high 以上の脆弱性に安定版の修正版が無い時だけ、影響する依存の経路を確かめて足し、修正版が出たら外す

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| npm の publish 用の environment を守る | taimei は npm に publish しない |
| IoC の scan を常に流す | 誤検知が多く、CI の負荷が高い。事件の時に都度流す |
| `CODEOWNERS` で `package.json` と `bun.lock` を守る | 人数が少なく、review で足りる |

## Consequences

- 新しい version への追従は 7 日遅れる
- Dependabot の PR は `open-pull-requests-limit: 5` で抑える
- `overrides` を足すと lockfile が大きく動き、review の負荷が上がる
