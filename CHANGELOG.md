# Changelog

## 2.1.0

- Pass a client name as the second argument to `forRoot` or `forRootAsync` and select a client with `@InjectMailgun(name)` or `getMailgunToken(name)`. The default token stays the same.
- Use `sendMailgun` to get an HTTP status and optional message ID and handle request failures as `MailgunSendError` without exposing SDK request data.
- Add a README example for sending a stored template with a PDF attachment.

## 2.0.0

### Breaking changes

- Version 2 supports NestJS 12 and ESM only. Use Node.js 22.12+ on the 22.x line or 24+. Applications on NestJS 8–10 or using the CommonJS build can stay on 1.2.2.
- Replace `MailgunService.instance()` with the SDK client injected by `@InjectMailgun()` or `@Inject(MAILGUN_TOKEN)`. The package no longer exports `MAILGUN_OPTIONS` or `connectionFactory`.
- Use `MailgunModuleOptions` for `forRoot` and `MailgunModuleAsyncOptions` for `forRootAsync`. Replace `MailgunAsyncOptions` and keep `MailgunOptions` for factory results. Choose exactly one of `useFactory`, `useClass` or `useExisting`. Only `useFactory` accepts `inject`.
- Missing, blank or non-string API keys and explicitly blank or non-string usernames now prevent client creation. The module does not contact Mailgun to validate credentials. Set `isGlobal` on the registration, outside the factory.

### Mailgun SDK migration

The [SDK](https://github.com/mailgun/mailgun.js/blob/master/CHANGELOG.md) range changed from `^10.2.4` to `~14.1.2`. Review the following changes if you use these APIs.

- Domains now use the v4 API for `list`, `get`, `create`, `update` and `verify`. Update any HTTP mocks for these endpoints.
- Replace `client.lists.list({ address })` with `client.lists.listByAddress({ address })` and use `total_count` instead of pagination links.
- Replace `client.ip_pools.delete(id, data)` with `client.ip_pools.destroy(id, data)`. For pool updates, use `add_ip` and `remove_ip` instead of the previous `ips` array.

### Added

- The username defaults to `'api'`. Set `isGlobal: false` to isolate registrations for different accounts.
- Import the full SDK client type from `@mindik/mailgun-nestjs/client`. The module and its configuration types can be used without the TypeScript DOM library.
- Use `useFetch: true` to opt into native fetch and FormData. The default transport still supports Node.js stream attachments.

See the [migration guide](README.md#migrating-from-v1).

## 1.2.2

- Restored CommonJS loading and named ESM imports for NestJS 8–10.
- Limited the npm package to the compiled library, declarations and metadata. Verified the packed archive in CI and enabled staged publishing on npm.
