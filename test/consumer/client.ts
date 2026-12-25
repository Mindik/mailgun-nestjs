import { sendMailgun } from '@mindik/mailgun-nestjs';
// With verbatimModuleSyntax this emits an empty ESM import of the client entry point.
import { type MailgunClient } from '@mindik/mailgun-nestjs/client';

// Check the method signature without invoking the function.
export async function send(client: MailgunClient): Promise<number> {
  const result = await client.messages.create('example.org', {
    from: 'sender@example.org',
    to: 'recipient@example.org',
    text: 'Hello',
  });

  // @ts-expect-error A message needs content.
  await client.messages.create('example.org', { to: 'recipient@example.org' });
  // @ts-expect-error A response status is numeric.
  result.status.toUpperCase();

  // @ts-expect-error The helper must enforce the same SDK input as messages.create.
  await sendMailgun(client, 'example.org', { to: 'recipient@example.org' });
  // @ts-expect-error A broader type argument cannot override the client's contract.
  await sendMailgun<object>(client, 'example.org', {});

  return result.status;
}

export async function invoice(client: MailgunClient, pdf: Buffer) {
  return sendMailgun(client, 'example.org', {
    from: 'Billing <billing@example.org>',
    to: 'alex@example.test',
    template: 'invoice',
    't:variables': JSON.stringify({ number: '123' }),
    attachment: {
      data: pdf,
      filename: 'invoice.pdf',
      contentType: 'application/pdf',
    },
  });
}
