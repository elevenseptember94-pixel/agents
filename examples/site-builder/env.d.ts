declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import("./src/server");
    durableNamespaces: "SiteBuilderAgent";
  }
  interface Env {
    OPENAI_API_KEY: string;
    SITE_SECRET: string;
    PUBLIC_ORIGIN: string;
    STRIPE_SECRET_KEY: string;
    STRIPE_WEBHOOK_SECRET: string;
    PAYPAL_ENV: string;
    PAYPAL_CLIENT_ID: string;
    PAYPAL_CLIENT_SECRET: string;
    PAYPAL_WEBHOOK_ID: string;
    SiteBuilderAgent: DurableObjectNamespace<
      import("./src/server").SiteBuilderAgent
    >;
  }
}
interface Env extends Cloudflare.Env {}
type StringifyValues<EnvType extends Record<string, unknown>> = {
  [Binding in keyof EnvType]: EnvType[Binding] extends string
    ? EnvType[Binding]
    : string;
};
declare namespace NodeJS {
  interface ProcessEnv extends StringifyValues<
    Pick<
      Cloudflare.Env,
      | "OPENAI_API_KEY"
      | "SITE_SECRET"
      | "PUBLIC_ORIGIN"
      | "STRIPE_SECRET_KEY"
      | "STRIPE_WEBHOOK_SECRET"
      | "PAYPAL_ENV"
      | "PAYPAL_CLIENT_ID"
      | "PAYPAL_CLIENT_SECRET"
      | "PAYPAL_WEBHOOK_ID"
    >
  > {}
}
