import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { NestFactory } from '@nestjs/core';
import { MAILGUN_TOKEN, MailgunModule, MailgunService } from '@mindik/mailgun-nestjs';

const require = createRequire(import.meta.url);
assert.equal(require('@mindik/mailgun-nestjs').MailgunModule, MailgunModule);

const app = await NestFactory.createApplicationContext(
  MailgunModule.forRoot({ username: 'api', key: 'consumer-test-key' }),
  { logger: false, abortOnError: false },
);

try {
  const client = app.get(MAILGUN_TOKEN);
  assert.equal(client, await app.get(MailgunService).instance());
  assert.equal(typeof client.messages.create, 'function');
} finally {
  await app.close();
}
