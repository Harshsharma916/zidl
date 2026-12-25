// Ambient types for the Zidl SDK's build-time env (Vite inlines VITE_* vars).
interface ImportMetaEnv {
  readonly VITE_ZIDL_API_BASE?: string
  readonly VITE_ZIDL_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
