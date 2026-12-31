// Written by scripts/deploy.mjs.
import { Output, randomString, Services } from "~templates-utils";
import { Input } from "./meta";

export function generate(input: Input): Output {
  const services: Services = [];
  services.push({
    type: "app",
    data: {
      serviceName: input.appServiceName,
      env: [`OTW_SETUP_CODE=${randomString(24)}`, "OTW_PUBLIC_URL=https://$(PRIMARY_DOMAIN)", "OTW_ALLOW_PRIVATE=false", "TZ=UTC"].join("\n"),
      source: { type: "image", image: input.appServiceImage },
      domains: [{ host: "$(EASYPANEL_DOMAIN)", port: 8080 }],
      mounts: [{ type: "volume", name: "data", mountPath: "/data" }],
    },
  });
  return { services };
}
