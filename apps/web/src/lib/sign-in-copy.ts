import { signInMessages } from "@sylphx/auth-solid";
import type { Locale } from "./locales";

const italian = {
  lastUsed: "Ultimo metodo", loading: "Caricamento…", retry: "Riprova", email: "Indirizzo email",
  verifyCode: "Verifica codice", resendCode: "Invia di nuovo", resendIn: (n: string) => "Reinvia tra " + n,
  continueProvider: (name: string) => "Continua con " + name, waitingPasskey: "Attendo la passkey…", usePasskey: "Usa una passkey",
  checkInbox: "Controlla la posta", chooseMethod: "Scegli un metodo di accesso", sendingCode: "Invio del codice…",
  emailCodeAction: "Inviami un codice", checkingCode: "Verifica…", changeEmail: "Cambia email",
  errors: { signin: "Accesso non riuscito. Riprova.", unavailable: "Connessione non riuscita. Riprova.", invalid_code: "Codice non valido. Riprova.", try_later: "Troppi tentativi. Riprova più tardi." },
};
export function authCopy(lang: Locale) {
  if (lang === "it") return italian;
  return signInMessages[lang === "zh-TW" ? "zh-Hant" : lang === "zh-CN" ? "zh-Hans" : lang];
}
