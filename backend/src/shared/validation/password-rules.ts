// The most used passwords that pass the length rule, compared without regard to case.
const COMMON = new Set(
  (
    "password password1 password12 password123 password1234 password! passw0rd p@ssw0rd p@ssword " +
    "12345678 123456789 1234567890 12345678910 123123123 1234512345 87654321 987654321 " +
    "11223344 1q2w3e4r 1q2w3e4r5t 1qaz2wsx qwerty12 qwerty123 qwerty1234 qwertyuiop qwerty123456 " +
    "asdfghjk asdfghjkl zxcvbnm123 abc12345 abcd1234 abcdefgh aa123456 a1234567 a123456789 " +
    "iloveyou iloveyou1 sunshine princess football baseball superman trustno1 whatever " +
    "welcome1 welcome123 admin123 administrator letmein1 changeme computer internet " +
    "starwars michelle jennifer 1234qwer q1w2e3r4 q1w2e3r4t5 monkey123 dragon123 master123 " +
    "йцукенгш йцукенгшщз пароль123 qazwsxedc 147258369 159753159 123qwe123 123456qwerty " +
    "google123 samsung1 liverpool chocolate privet123 parol123 ukraine1 ukraine123 україна1"
  ).split(" "),
);

/** Why a password is too easy to guess, or undefined when it is acceptable. */
export function weakPasswordReason(password: string): string | undefined {
  if (password.trim() === "") return "Must not consist of spaces only";

  if (/^(.)\1*$/su.test(password)) return "Must not repeat a single character";

  if (COMMON.has(password.toLowerCase())) return "This password is too common";

  return undefined;
}
