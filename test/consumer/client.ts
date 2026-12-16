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

  return result.status;
}
