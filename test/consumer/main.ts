import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  InjectMailgun,
  MAILGUN_TOKEN,
  MailgunModule,
  type MailgunOptions,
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
  constructor(@InjectMailgun() readonly client: EmailClient) {}
}

@Module({
  imports: [
    MailgunModule.forRootAsync({
      useFactory: (): MailgunOptions => ({ key: 'consumer-test-key' }),
    }),
  ],
  providers: [EmailService],
})
class AppModule {}

const app = await NestFactory.createApplicationContext(AppModule, {
  logger: false,
  abortOnError: false,
});

try {
  const { client } = app.get(EmailService);
  assert.equal(client, app.get(MAILGUN_TOKEN));
  assert.equal(typeof client.messages.create, 'function');
} finally {
  await app.close();
}
