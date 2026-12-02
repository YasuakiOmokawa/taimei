# ADR-0009: e2e が使う taimei-auth を SDK の版で固定し、SDK に入った compose の断片で起動する

- **Status**: Accepted。2026-10-22 に改訂した (#646)。この決定を開発環境にも広げた
- **Date**: 2026-10-20 (改訂 2026-10-22)
- **Supersedes**: ADR-0003
- **References**: #631、#634、#646、taimei-code/taimei-auth#285、taimei-auth の ADR-0020、taimei-code/taimei-auth#660、taimei-code/taimei-auth#665

## Context

ADR-0003 は e2e の taimei-auth を submodule `vendor/taimei-auth` の commit で固定した。taimei は taimei-auth の Dockerfile の target・migrate と起動の command・内部の環境変数の名前・auth の Postgres を `docker-compose.e2e.yml` に書き、taimei-auth が内部を変えると taimei の e2e が落ちた。版の固定も root の SDK と submodule の 2 か所に分かれ、SDK と server を別の PR で上げる間、e2e は新しい経路を通らなかった。

taimei-auth は SDK 3.6.0 から、試験用の image を SDK と同じ版で GHCR に private で出し、その digest を埋めた compose の断片 `testing/compose.yml` を SDK の package に入れている。

## Decision

- e2e は root の `node_modules` にある SDK の断片を `docker-compose.e2e.yml` の `include:` で読み、taimei-auth に渡すのは `e2e/taimei-auth.env` の `TAIMEI_AUTH_*` だけにする
- taimei-auth の成果物の版を固定するのは root の `package.json` の `@taimei-code/auth-client` の 1 か所にする。上げるのは Dependabot の `bun` の SDK の PR で、submodule と Dependabot の `gitsubmodule` は消す
- e2e の container は root の SDK を read-only で mount する。e2e の package に SDK を足さない
- CI は compose の前に root で `bun install` し、`docker login ghcr.io` する。どちらも既存の `NPM_TOKEN` (`read:packages`) を使う
- 開発用の `docker-compose.yml` も同じ断片を `include:` し、env file は e2e の `e2e/taimei-auth.env` を共有する。browser が taimei-auth に届くよう、host の 3100 だけを `include:` の override (`docker-compose.taimei-auth-port.yml`) で開く。親ディレクトリに clone した taimei-auth の compose と共有ネットワーク `taimei-network` はやめる

ADR-0003 は「`auth-client-v*` の tag で固定する」を、server だけの変更を拾えないとして棄却した。この ADR はその棄却を撤回する。taimei-auth の server だけの merge は、次の SDK の release まで taimei の e2e に届かない。代わりに、SDK と試験用の image が同じ版で出るので、e2e が SDK と違う版の server と走ることは起きない。

## Considered Options

- **submodule の断片を `include:` する**: 版の固定が SDK と submodule の 2 か所に残る。
- **e2e を root の workspace に入れて mount をやめる**: lockfile と `node_modules` を共有し、app の image に試験用の package が入る。

## Consequences

- 前提条件 (ADR-0003 から引き継ぐ、未了): Dependabot の secret に `NPM_TOKEN` を登録する。SDK の bump の PR が taimei-auth を上げる唯一の経路になり、登録が無いとその PR の e2e は `bun install` と `docker login` で落ちる。
- local で開発環境と e2e を動かす前に、root の `bun install` と GHCR への login が要る (手順は `e2e/README.md` の「前提」)。
- 断片の DB は run のたびに空になる。開発環境の auth の DB も起動のたびに空になる (taimei-auth#306 で消えない DB が SDK に入るまで)。追記 (2026-10-26、#650): SDK 3.7.0 から断片の DB は volume に残り、`down` の後の `up` でも消えない。空にするのは `down -v`。
- 開発環境は未リリースの taimei-auth の working tree では動かない。taimei-auth の変更は SDK の release を経て開発環境に届く。 追記 (2026-11-28、#717): `bun run up:auth-dev` は SDK の上書きの file で、同じ machine で動く taimei-auth の開発環境 (working tree) につなぐ。`docker compose up` の起動と e2e は今までどおり SDK の試験用の image を相手にする。
- Decision のとおり e2e の package に SDK を足さないので、e2e の spec が mount した SDK を import すると、fallow はそれを unlisted dependency とみなす。`.fallowrc.json` の `ignoreDependencies` に SDK を入れて、この検出から外す。 追記 (2026-12-01、#725): e2e の spec が import するのは本番以外の package `@taimei-code/auth-client-non-production` になった。本番以外の package も同じ理由で `ignoreDependencies` に入れ、e2e の container に SDK と並べて read-only で mount する。
- 追記 (2026-12-01、#725): taimei-auth が SDK を本番と本番以外の 2 つの package に分けた (taimei-auth の ADR)。taimei は SDK を dependency に、本番以外の package `@taimei-code/auth-client-non-production` を devDependency に入れる。版を固定する場所は 2 つになるが、taimei の試験が 2 つの版の一致を確かめ、Dependabot は 2 つを 1 つの group で上げる。「e2e が SDK と違う版の server と走ることは起きない」という本文の保証は、この試験で保たれる。e2e のブラウザは taimei-auth の host を解決しない。taimei-auth の画面に依存する試験を書けないようにするためである。
- 追記 (2026-12-02、taimei-code/taimei-auth#665): SDK 7.0.0 は本番以外のものを配らず、本番以外の package 7.0.0 は実行時に SDK を読まない。Decision の「e2e の container は root の SDK を read-only で mount する」と、`ignoreDependencies` に SDK を入れることをやめ、どちらも本番以外の package だけにする。e2e の spec が SDK を import すると、fallow が unlisted dependency として止め、container では module が見つからず落ちる。
- 追記 (2026-12-02、#727): 断片の secret (taimei-auth の session cookie の署名の鍵) は SDK 6.6.0 (taimei-code/taimei-auth#662) から既定値を持つので、taimei は試験の環境に secret を渡さない。Decision の「taimei-auth に渡すのは `e2e/taimei-auth.env` の `TAIMEI_AUTH_*` だけ」のうち、secret は渡す値から除く。secret を書き戻すと `src/__tests__/taimei-auth-knowledge.test.ts` の試験が落ちる。渡すのをやめた後に volume に残った session の扱いは、SDK の `CHANGELOG.md` の 6.6.0 の節にある。
