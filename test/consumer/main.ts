import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  getMailgunToken,
  InjectMailgun,
  MAILGUN_TOKEN,
  MailgunModule,
  MailgunSendError,
  sendMailgun,
  type MailgunOptions,
  type MailgunSendResult,
} from '@mindik/mailgun-nestjs';

// @ts-expect-error The Node-only program must not pick up DOM globals.
void globalThis.document;

interface EmailClient {
  messages: {
    create(
      domain: string,
      message: { to: string; text: string },
    ): Promise<{ status: number }>;
  };
}

@Injectable()
class EmailService {
  constructor(
    @InjectMailgun() readonly client: EmailClient,
    @InjectMailgun('eu') readonly eu: EmailClient,
  ) {}

  send(to: string): Promise<MailgunSendResult> {
    return sendMailgun(this.eu, 'example.test', { to, text: 'Hello' });
  }
}

@Module({
  imports: [
    MailgunModule.forRootAsync({
      useFactory: (): MailgunOptions => ({ key: 'consumer-test-key' }),
    }),
    MailgunModule.forRoot(
      { key: 'eu-key', url: 'https://api.eu.mailgun.net' },
      'eu',
    ),
  ],
  providers: [EmailService],
})
class AppModule {}

const app = await NestFactory.createApplicationContext(AppModule, {
  logger: false,
  abortOnError: false,
});

try {
  const { client, eu } = app.get(EmailService);
  assert.equal(client, app.get(MAILGUN_TOKEN));
  assert.equal(eu, app.get(getMailgunToken('eu')));
  assert.notEqual(eu, client);
  assert.equal(typeof client.messages.create, 'function');

  const failure = { messages: { create: async () => ({ status: 429 }) } };
  await assert.rejects(
    sendMailgun(failure, 'example.test', { text: 'Hi' }),
    MailgunSendError,
  );
} finally {
  await app.close();
}
