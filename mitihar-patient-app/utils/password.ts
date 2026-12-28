/** The server's rule: 8 characters with a letter and a number. */
export const passwordOk = (pw: string) => pw.length >= 8 && /\p{L}/u.test(pw) && /\d/.test(pw);
