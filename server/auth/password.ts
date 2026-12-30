import argon2 from 'argon2';

type ArgonOptions = NonNullable<Parameters<typeof argon2.hash>[1]>;

function getArgon2Options(): ArgonOptions {
  return {
    type: argon2.argon2id as ArgonOptions['type'],
    memoryCost: Number(process.env.ARGON2_MEMORY_KIB || 65536),
    timeCost: Number(process.env.ARGON2_ITERATIONS || 3),
    parallelism: Number(process.env.ARGON2_PARALLELISM || 4),
  };
}

export async function hashPassword(password: string): Promise<string> {
  const hash = await argon2.hash(password, getArgon2Options());
  return String(hash);
}

export async function verifyPassword(
  hash: string,
  password: string
): Promise<boolean> {
  try {
    return await argon2.verify(String(hash), password);
  } catch {
    return false;
  }
}
