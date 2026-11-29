"use client";

import { useSearchParams } from "next/navigation";
import { useFormStatus } from "react-dom";
import { signInWithGoogle } from "./actions";

const URL_ERRORS: Record<string, string> = {
  link: "Sign-in didn't finish. Please try again.",
  cancelled: "Sign-in was cancelled.",
  google: "Google sign-in isn't available right now. Please try again later.",
  not_configured: "Sign-in isn't set up yet.",
};

function GoogleButton() {
  const { pending } = useFormStatus();
  return (
    <button className="button" disabled={pending}>
      {pending ? "Opening Google..." : "Continue with Google"}
    </button>
  );
}

export function LoginForm() {
  const urlError = URL_ERRORS[useSearchParams().get("error") ?? ""];
  return (
    <>
      {urlError && <p className="card error">{urlError}</p>}
      <form action={signInWithGoogle}>
        <GoogleButton />
      </form>
    </>
  );
}
