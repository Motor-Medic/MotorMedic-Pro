/// <reference types="vite/client" />

interface Window {
  __turnstileVerify?: (token: string) => void;
}
