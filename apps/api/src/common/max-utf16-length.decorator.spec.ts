import { validate } from 'class-validator';
import { MAX_UTF16_LENGTH, MaxUtf16Length } from './max-utf16-length.decorator';

class Limited {
  @MaxUtf16Length(200)
  value: unknown;
}

async function errorsFor(value: unknown): Promise<Record<string, string>[]> {
  const target = new Limited();
  target.value = value;
  const errors = await validate(target);
  return errors.map((error) => error.constraints ?? {});
}

describe('MaxUtf16Length', () => {
  it('accepts a string exactly at the limit', async () => {
    await expect(errorsFor('a'.repeat(200))).resolves.toEqual([]);
  });

  it('accepts 200 ASCII characters and rejects 201', async () => {
    await expect(errorsFor('x'.repeat(200))).resolves.toEqual([]);
    await expect(errorsFor('x'.repeat(201))).resolves.toEqual([
      { [MAX_UTF16_LENGTH]: 'value must be at most 200 UTF-16 code units' },
    ]);
  });

  it('counts an emoji as 2 code units: 100 pass, 101 fail', async () => {
    const emoji = '😀';
    expect(emoji.length).toBe(2);

    await expect(errorsFor(emoji.repeat(100))).resolves.toEqual([]);
    await expect(errorsFor(emoji.repeat(101))).resolves.toEqual([
      { [MAX_UTF16_LENGTH]: 'value must be at most 200 UTF-16 code units' },
    ]);
  });

  it.each([123, null, { length: 1 }, ['a']])(
    'rejects a value that is not a string (%p)',
    async (value) => {
      await expect(errorsFor(value)).resolves.toHaveLength(1);
    },
  );
});
