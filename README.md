# Mailgun for NestJS

[![npm](https://img.shields.io/npm/v/@mindik/mailgun-nestjs.svg)](https://www.npmjs.com/package/@mindik/mailgun-nestjs)
[![CI](https://github.com/Mindik/mailgun-nestjs/actions/workflows/ci.yml/badge.svg)](https://github.com/Mindik/mailgun-nestjs/actions/workflows/ci.yml)
[![License](https://img.shields.io/npm/l/@mindik/mailgun-nestjs.svg)](LICENSE)

Inject the official [Mailgun SDK](https://github.com/mailgun/mailgun.js) into NestJS services. Use [named clients](#named-clients) for multiple accounts and [send a template with a PDF](#send-a-template-with-a-pdf) while keeping credentials out of errors.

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
import { InjectMailgun, sendMailgun } from '@mindik/mailgun-nestjs';
import type { MailgunClient } from '@mindik/mailgun-nestjs/client';

@Injectable()
export class EmailService {
  constructor(@InjectMailgun() private readonly client: MailgunClient) {}

  async sendWelcome(email: string) {
    const domain = process.env.MAILGUN_DOMAIN?.trim();
    if (!domain) throw new Error('MAILGUN_DOMAIN is required');

    return sendMailgun(this.client, domain, {
      from: `Welcome <hello@${domain}>`,
      to: [email],
      subject: 'Welcome!',
      text: 'Thanks for joining us.',
    });
  }
}
```

### Handling send results

Call `await this.emailService.sendWelcome(email)` from another provider. `sendMailgun` calls the SDK once and returns the HTTP `status` and optional message `id`. A 2xx response means that Mailgun accepted the request for processing. Use Mailgun events to confirm delivery.

On an SDK error or a non-2xx response, the helper throws `MailgunSendError` with an optional HTTP failure status (`error.status`). A timeout or local validation failure can leave this status undefined. The helper discards the original error, headers and request details. Direct calls to `client.messages.create()` keep the SDK's original results and errors. Avoid logging the raw client, configuration or SDK errors.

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

## Named clients

Keep the default registration for `@InjectMailgun()` and add a second entry to the module's `imports` for an EU account.

```ts
MailgunModule.forRootAsync(
  {
    useFactory: () => ({
      key: process.env.MAILGUN_EU_API_KEY ?? '',
      url: 'https://api.eu.mailgun.net',
    }),
  },
  'eu',
);
```

Use `@InjectMailgun('eu')` or `@Inject(getMailgunToken('eu'))`. Both inject the original SDK client. A named registration only provides its own token. `getMailgunToken()` returns the existing `MAILGUN_TOKEN`.

Choose a unique, case-sensitive name without leading or trailing whitespace. Pass it as the second argument to `forRoot` or `forRootAsync`, for example `MailgunModule.forRoot({ key }, 'eu')`. Nest needs the name before it calls an async factory.

## Send a template with a PDF

Create an `invoice` template containing `{{number}}` on your EU sending domain. This example uses the named client above and the default transport. Register `InvoiceService` in your module's `providers` and pass the domain, recipient, invoice number and PDF buffer to `send`.

```ts
import { Injectable } from '@nestjs/common';
import { InjectMailgun, sendMailgun } from '@mindik/mailgun-nestjs';
import type { MailgunClient } from '@mindik/mailgun-nestjs/client';

@Injectable()
export class InvoiceService {
  constructor(@InjectMailgun('eu') private readonly client: MailgunClient) {}

  send(domain: string, email: string, number: string, pdf: Buffer) {
    return sendMailgun(this.client, domain, {
      from: `Billing <billing@${domain}>`,
      to: email,
      template: 'invoice',
      't:variables': JSON.stringify({ number }),
      attachment: {
        data: pdf,
        filename: 'invoice.pdf',
        contentType: 'application/pdf',
      },
    });
  }
}
```

## Configuration

Registration is global by default. Set `isGlobal: false` on `forRoot` or `forRootAsync` to limit the client to the importing module.

Along with `key`, the module accepts the SDK's `username`, `url`, `timeout`, `proxy`, `public_key` and `useFetch` options. An explicit username must be a non-blank string.

- The default transport uses `form-data` and supports Node.js stream attachments. Pass `t:variables` as a JSON string to avoid an SDK warning about object values.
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

## License

[MIT](LICENSE)
