/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_ENV?: string;
  readonly VITE_CONFIGCAT_SDK_KEY?: string;
  readonly VITE_FF_DECADES?: string;
  readonly VITE_FF_INTERNATIONAL?: string;
  readonly VITE_FF_WISHLIST?: string;
  readonly VITE_STAGE_BUILD_NUMBER?: string;
  readonly VITE_STAGE_BUILD_SHA?: string;
  readonly VITE_STAGE_BUILD_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
