# Mailgun for NestJS

[![npm](https://img.shields.io/npm/v/@mindik/mailgun-nestjs.svg)](https://www.npmjs.com/package/@mindik/mailgun-nestjs)
[![CI](https://github.com/Mindik/mailgun-nestjs/actions/workflows/ci.yml/badge.svg)](https://github.com/Mindik/mailgun-nestjs/actions/workflows/ci.yml)
[![License](https://img.shields.io/npm/l/@mindik/mailgun-nestjs.svg)](LICENSE)

Inject the official [Mailgun SDK](https://github.com/mailgun/mailgun.js) into NestJS services to send email, manage mailing lists and access the rest of the Mailgun API. By default, each registration creates one shared client.

## Installation

Version 2 supports **NestJS 12** and ships as **ES modules**. Use Node.js **22.12+** on the 22.x line or **24+**. Use NestJS 12.0.1 or later in the 12.x line to avoid a peer dependency conflict in `@nestjs/core@12.0.0`.

```sh
npm install @mindik/mailgun-nestjs@2
```

For NestJS 8–10 or a CommonJS build, use `@mindik/mailgun-nestjs@1.2.2`. For an existing application, see [Migrating from v1](#migrating-from-v1).

For the TypeScript examples, set `"type": "module"` in `package.json` and use the following `tsconfig.json` settings.

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "target": "ES2023",
    "types": ["node"],
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true
  }
}
```

## Quick start

Set `MAILGUN_API_KEY` to a [Mailgun API key](https://documentation.mailgun.com/docs/mailgun/api-reference/mg-auth) and `MAILGUN_DOMAIN` to your sending domain. Keep credentials outside source control.

```ts
// app.module.ts
import { Module } from '@nestjs/common';
import { MailgunModule } from '@mindik/mailgun-nestjs';
import { EmailService } from './email.service.js';

@Module({
  imports: [
    MailgunModule.forRoot({
      key: process.env.MAILGUN_API_KEY ?? '',
    }),
  ],
  providers: [EmailService],
})
export class AppModule {}
```

The username defaults to `'api'`. For a [domain in the EU region](https://documentation.mailgun.com/docs/mailgun/api-reference/api-overview), add `url: 'https://api.eu.mailgun.net'` next to `key`. A missing, non-string or blank key stops application startup. The module makes no network requests during initialization.

```ts
// email.service.ts
import { Injectable } from '@nestjs/common';
import { InjectMailgun } from '@mindik/mailgun-nestjs';
import type { MailgunClient } from '@mindik/mailgun-nestjs/client';

@Injectable()
export class EmailService {
  constructor(@InjectMailgun() private readonly client: MailgunClient) {}

  async sendWelcome(email: string) {
    const domain = process.env.MAILGUN_DOMAIN?.trim();
    if (!domain) throw new Error('MAILGUN_DOMAIN is required');

    const { id, status } = await this.client.messages.create(domain, {
      from: `Welcome <hello@${domain}>`,
      to: [email],
      subject: 'Welcome!',
      text: 'Thanks for joining us.',
    });

    return { id, status };
  }
}
```

Inject `EmailService` into another provider in the same module and call `await this.emailService.sendWelcome(email)`. Mailgun errors propagate to the caller. Avoid logging the raw client or configuration because they can contain credentials.

### Client types

`@InjectMailgun()` and `@Inject(MAILGUN_TOKEN)` resolve the same SDK client. The optional `/client` import provides its full TypeScript type. Use `import type` as shown above. No extra package is required.

The SDK declarations reference browser types, which TypeScript includes by default. If your server project explicitly excludes `DOM` from `compilerOptions.lib`, you can keep that setting. Omit the `/client` import and define just the methods you use. This example replaces the type import in `email.service.ts`.

```ts
interface MailgunClient {
  messages: {
    create(
      domain: string,
      data: { from: string; to: string[]; subject: string; text: string },
    ): Promise<{ id?: string; status: number }>;
  };
}
```

## Configuration

Registration is global by default. Set `isGlobal: false` on `forRoot` or `forRootAsync` to limit the client to the importing module. For multiple accounts, register each client locally in its own module.

Along with `key`, the module accepts the SDK's `username`, `url`, `timeout`, `proxy`, `public_key` and `useFetch` options. An explicit username must be a non-blank string.

- The default transport uses `form-data` and supports Node.js stream attachments and object-valued `t:variables`.
- With [`useFetch: true`](https://github.com/mailgun/mailgun.js#fetch-api-usage), the SDK uses native `FormData`. Use a `Blob` or `File` for attachments and JSON-encode template variables. The SDK rejects `proxy` in this mode.

### Async configuration

Use `forRootAsync` with exactly one of `useFactory`, `useClass` or `useExisting`. Only `useFactory` accepts `inject`. Place `isGlobal` on the registration. Factories return `MailgunOptions` or a promise of it.

With singleton dependencies, the module validates the configuration and creates the client at startup. If your factory injects a request-scoped provider, Nest defers both steps until the client is resolved for each request.

If your app uses `@nestjs/config`, replace the quick start's `app.module.ts` with the following.

```ts
// app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MailgunModule } from '@mindik/mailgun-nestjs';
import { EmailService } from './email.service.js';

@Module({
  imports: [
    MailgunModule.forRootAsync({
      imports: [ConfigModule.forRoot()],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        key: config.getOrThrow<string>('MAILGUN_API_KEY'),
      }),
    }),
  ],
  providers: [EmailService],
})
export class AppModule {}
```

With `useClass`, Nest creates a provider implementing `MailgunOptionsFactory`. With `useExisting`, import the module that exports the provider. Both call its `createMailgunOptions()` method.

## Migrating from v1

| In 1.x                                            | In 2.0                                                                                   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `MailgunModule.forRoot({ username: 'api', key })` | Still supported. You can shorten it to `MailgunModule.forRoot({ key })`.                 |
| `await mailgunService.instance()`                 | Inject the client directly with `@InjectMailgun()` or `@Inject(MAILGUN_TOKEN)`.          |
| `MailgunAsyncOptions`                             | Use `MailgunModuleAsyncOptions`.                                                         |
| `MailgunOptions`                                  | Use `MailgunModuleOptions` for registration and `MailgunOptions` for factory results.    |
| `MAILGUN_OPTIONS` or `connectionFactory`          | Read configuration from your application and inject the client through the public token. |
| SDK deep imports                                  | Use [the optional client type](#client-types).                                           |

The module now uses `mailgun.js` 14.1.x. Sending via `client.messages.create(domain, data)` keeps the same call shape. Check the [migration notes](https://github.com/Mindik/mailgun-nestjs/blob/main/CHANGELOG.md) if you manage domains, mailing lists or IP pools.

## Development

Use Node.js 26 for development. If you use nvm, run `nvm use` in the project directory.

```sh
npm ci
npm run lint
npm run format:check
npm run typecheck
npm test
npm run test:consumer
```

The consumer test installs the packed library into a temporary NestJS application and compiles it with and without DOM types. It needs npm registry access. Tests use placeholder keys and send no email.

The library builds with `@types/node` 22. The test app installs the major version of `@types/node` that matches its Node.js runtime. NestJS and TypeScript default to the versions in `package-lock.json`.

To reproduce the compatibility check, run this command on Node.js 22.12.0. The overrides apply only to the test app.

```sh
NEST_CONSUMER_VERSION=12.0.1 TYPESCRIPT_CONSUMER_VERSION=6.0.3 npm run test:consumer
```

### Releasing to npm

Publish a stable GitHub Release from `main` as the repository owner. The tag must match the package version, for example `v2.0.0`. The [release workflow](https://github.com/Mindik/mailgun-nestjs/actions/workflows/publish.yml) runs CI and stages the tested archive. Verify its SHA-1 against the workflow summary in npm **Staged Packages**, then approve with 2FA.

## License

[MIT](LICENSE)
