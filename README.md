# Mailgun for NestJS

[![npm](https://img.shields.io/npm/v/@mindik/mailgun-nestjs.svg)](https://www.npmjs.com/package/@mindik/mailgun-nestjs)
[![CI](https://github.com/Mindik/mailgun-nestjs/actions/workflows/ci.yml/badge.svg)](https://github.com/Mindik/mailgun-nestjs/actions/workflows/ci.yml)
[![License](https://img.shields.io/npm/l/@mindik/mailgun-nestjs.svg)](LICENSE)

Inject the official [Mailgun client](https://www.npmjs.com/package/mailgun.js) into NestJS services. Version 1.2.2 supports NestJS 8–10 and restores CommonJS loading and named imports from ESM.

## Installation

```bash
npm i @mindik/mailgun-nestjs
```

## Quick Start

Set `MAILGUN_API_KEY` and `MAILGUN_DOMAIN` in your environment. Use your Mailgun sending domain and keep the API key out of source control.

For a CommonJS application, use these settings in `tsconfig.json`.

```json
{
  "compilerOptions": {
    "module": "commonjs",
    "esModuleInterop": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true
  }
}
```

Register the module once. For a domain in the EU region, include `url: 'https://api.eu.mailgun.net'` alongside `username` and `key`.

```TypeScript
// app.module.ts
import { Module } from '@nestjs/common';
import { MailgunModule } from '@mindik/mailgun-nestjs';
import { AppService } from './app.service';

const key = process.env.MAILGUN_API_KEY?.trim();
if (!key) throw new Error('MAILGUN_API_KEY is required');

@Module({
  imports: [MailgunModule.forRoot({ username: 'api', key })],
  providers: [AppService],
})
export class AppModule {}
```

If your application uses `@nestjs/config`, you can register the module with `forRootAsync` instead.

```TypeScript
// app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MailgunModule } from '@mindik/mailgun-nestjs';
import { AppService } from './app.service';

@Module({
  imports: [
    MailgunModule.forRootAsync({
      imports: [ConfigModule.forRoot()],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const key = config.get<string>('MAILGUN_API_KEY')?.trim();
        if (!key) throw new Error('MAILGUN_API_KEY is required');

        return { username: 'api', key };
      },
    }),
  ],
  providers: [AppService],
})
export class AppModule {}
```

Inject the SDK client with `@InjectMailgun()`, a shorthand for `@Inject(MAILGUN_TOKEN)`. The client type comes from the public `MailgunService.instance()` method.

```TypeScript
// app.service.ts
import { Injectable } from '@nestjs/common';
import { InjectMailgun, type MailgunService } from '@mindik/mailgun-nestjs';

type MailgunClient = Awaited<ReturnType<MailgunService['instance']>>;

@Injectable()
export class AppService {
  constructor(@InjectMailgun() private readonly mg: MailgunClient) {}

  async sendWelcome(email: string) {
    const domain = process.env.MAILGUN_DOMAIN?.trim();
    if (!domain) throw new Error('MAILGUN_DOMAIN is required');

    return this.mg.messages.create(domain, {
      from: `Mailgun <mailgun@${domain}>`,
      to: [email],
      subject: 'Welcome!',
      text: 'Thanks for signing up.',
      html: '<h1>Thanks for signing up.</h1>',
    });
  }
}
```

Return the SDK response to the caller so it can inspect the message ID and status. If Mailgun rejects the request, the error propagates to the caller.

To use `AppService` from another service in the same module, add both to `providers`, for example `providers: [AppService, UsersService]`.

```TypeScript
// users.service.ts
import { Injectable } from '@nestjs/common';
import { AppService } from './app.service';

@Injectable()
export class UsersService {
  constructor(private readonly appService: AppService) {}

  async welcome(email: string) {
    const { id, status } = await this.appService.sendWelcome(email);
    return { id, status };
  }
}
```

## Contributing

Any suggestions for improving the project are welcome.

1. Fork the repository
2. Create your branch (git checkout -b my-branch)
3. Commit any changes to your branch
4. Push your changes to your remote branch
5. Open a pull request

Run `npm run test:consumer` to install the packed library in an isolated NestJS application and check both CommonJS and ESM imports. The test requires npm registry access and sends no email.

### Releasing to npm

Publish a stable GitHub Release from `main` as the repository owner. The tag must match the package version, for example `v1.2.2`. The [release workflow](https://github.com/Mindik/mailgun-nestjs/actions/workflows/publish.yml) runs CI and stages the tested archive. Verify its SHA-1 against the workflow summary in npm **Staged Packages**, then approve with 2FA.

## License

Distributed under the MIT License. See [LICENSE](https://github.com/Mindik/mailgun-nestjs/blob/main/LICENSE) for more information.

## Acknowledgements

- [nestjs](https://nestjs.com/)

- [@nestjsplus/dyn-schematics](https://github.com/nestjsplus/dyn-schematics)

- [@mailgun/mailgun.js](https://www.npmjs.com/package/mailgun.js)
