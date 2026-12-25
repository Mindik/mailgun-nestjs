export const MAILGUN_TOKEN = Symbol('MAILGUN_TOKEN');

export function getMailgunToken(name?: string): symbol {
  if (name === undefined) {
    return MAILGUN_TOKEN;
  }
  if (typeof name !== 'string' || !name || name !== name.trim()) {
    throw new Error(
      'MailgunModule: name must be a non-empty string without surrounding whitespace.',
    );
  }

  return Symbol.for(`@mindik/mailgun-nestjs:${name}`);
}
