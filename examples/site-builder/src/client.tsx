import "./styles.css";
import { Suspense, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useAgent } from "agents/react";
import {
  Badge,
  Button,
  Empty,
  PoweredByCloudflare,
  Surface,
  Text
} from "@cloudflare/kumo";
import {
  ArrowsClockwiseIcon,
  CreditCardIcon,
  InfoIcon,
  MoonIcon,
  ShieldCheckIcon,
  SparkleIcon,
  SunIcon
} from "@phosphor-icons/react";

import type { Order, SiteState } from "./server";

const SITE_ID = "demo-store";

const EXAMPLE_BRIEFS = [
  "A one-person ceramics studio selling hand-thrown mugs, plus a monthly glaze-technique newsletter.",
  "A security consultancy offering a fixed-price threat model review and an ongoing retainer.",
  "A field recording label selling a sample pack and a monthly subscription to new releases."
];

type ConnectionStatus = "connecting" | "connected" | "disconnected";

function ModeToggle() {
  const [mode, setMode] = useState(
    () => localStorage.getItem("theme") || "light"
  );

  useEffect(() => {
    document.documentElement.setAttribute("data-mode", mode);
    document.documentElement.style.colorScheme = mode;
    localStorage.setItem("theme", mode);
  }, [mode]);

  return (
    <Button
      variant="ghost"
      shape="square"
      aria-label="Toggle theme"
      onClick={() => setMode((m) => (m === "light" ? "dark" : "light"))}
      icon={mode === "light" ? <MoonIcon size={16} /> : <SunIcon size={16} />}
    />
  );
}

function ConnectionIndicator({ status }: { status: ConnectionStatus }) {
  const dot =
    status === "connected"
      ? "bg-green-500"
      : status === "connecting"
        ? "bg-yellow-500"
        : "bg-red-500";
  const label =
    status === "connected"
      ? "Connected"
      : status === "connecting"
        ? "Connecting..."
        : "Disconnected";

  return (
    <output className="flex items-center gap-2">
      <span className={`size-2 rounded-full ${dot}`} />
      <span className="text-xs text-kumo-subtle">{label}</span>
    </output>
  );
}

function money(order: Order) {
  const symbol =
    order.currency === "USD" ? "$" : order.currency === "EUR" ? "€" : "£";
  return `${symbol}${(order.amount / 100).toFixed(2)}`;
}

function App() {
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("connecting");
  const [brief, setBrief] = useState(EXAMPLE_BRIEFS[0]);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [previewKey, setPreviewKey] = useState(0);

  const agent = useAgent<SiteState>({
    agent: "site-builder-agent",
    name: SITE_ID,
    onOpen: useCallback(() => setConnectionStatus("connected"), []),
    onClose: useCallback(() => setConnectionStatus("disconnected"), []),
    onError: useCallback((event: Event) => {
      console.error("Agent connection error", event);
      setConnectionStatus("disconnected");
    }, [])
  });

  const state = agent.state;

  const refreshOrders = useCallback(async () => {
    try {
      setOrders((await agent.call("listOrders")) as Order[]);
    } catch (err) {
      console.error("Could not load orders", err);
    }
  }, [agent]);

  useEffect(() => {
    if (connectionStatus === "connected") void refreshOrders();
  }, [connectionStatus, refreshOrders]);

  const build = useCallback(async () => {
    setBuilding(true);
    setError(null);
    try {
      await agent.call("build", [brief]);
      setPreviewKey((key) => key + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBuilding(false);
    }
  }, [agent, brief]);

  const ready = state?.status === "ready";

  return (
    <div className="flex flex-col h-screen bg-kumo-elevated">
      <header className="px-5 py-4 bg-kumo-base border-b border-kumo-line">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold text-kumo-default">
              Site Builder
            </h1>
            <Badge variant="secondary">
              <ShieldCheckIcon size={12} weight="bold" className="mr-1" />
              Stripe + PayPal
            </Badge>
          </div>
          <div className="flex items-center gap-3">
            <ConnectionIndicator status={connectionStatus} />
            <ModeToggle />
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-5 py-6 space-y-5">
          <Surface className="p-4 rounded-xl ring ring-kumo-line">
            <div className="flex gap-3">
              <InfoIcon
                size={20}
                weight="bold"
                className="text-kumo-accent shrink-0 mt-0.5"
              />
              <div>
                <Text size="sm" bold>
                  An agent that builds a storefront — without writing the
                  storefront
                </Text>
                <span className="mt-1 block">
                  <Text size="xs" variant="secondary">
                    Describe a business. The agent generates validated{" "}
                    <em>copy</em> — never markup, never code, never a price. The
                    page, its Content-Security-Policy, and both payment
                    integrations are fixed code the model cannot reach. Checkout
                    accepts a product id and reads the amount from the server's
                    own catalog.
                  </Text>
                </span>
              </div>
            </div>
          </Surface>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-5">
              <Surface className="rounded-xl ring ring-kumo-line overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2 border-b border-kumo-line bg-kumo-base">
                  <div className="flex items-center gap-2">
                    <SparkleIcon size={16} className="text-kumo-inactive" />
                    <Text size="xs" variant="secondary" bold>
                      Brief
                    </Text>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<SparkleIcon size={14} weight="fill" />}
                    onClick={build}
                    loading={building}
                  >
                    Build site
                  </Button>
                </div>
                <textarea
                  aria-label="Brief"
                  value={brief}
                  onChange={(event) => setBrief(event.target.value)}
                  className="w-full min-h-[120px] p-4 text-sm bg-kumo-elevated text-kumo-default resize-y outline-none"
                />
                <div className="flex flex-wrap gap-2 px-4 py-3 border-t border-kumo-line">
                  {EXAMPLE_BRIEFS.map((example, index) => (
                    <Button
                      key={example}
                      variant="secondary"
                      size="sm"
                      onClick={() => setBrief(example)}
                    >
                      Example {index + 1}
                    </Button>
                  ))}
                </div>
              </Surface>

              {error && (
                <Surface className="rounded-xl ring ring-kumo-line p-4">
                  <Badge variant="destructive">Error</Badge>
                  <span className="mt-2 block">
                    <Text size="xs" variant="secondary">
                      {error}
                    </Text>
                  </span>
                </Surface>
              )}

              <Surface className="rounded-xl ring ring-kumo-line overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2 border-b border-kumo-line bg-kumo-base">
                  <div className="flex items-center gap-2">
                    <CreditCardIcon size={16} className="text-kumo-inactive" />
                    <Text size="xs" variant="secondary" bold>
                      Orders
                    </Text>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<ArrowsClockwiseIcon size={14} />}
                    onClick={refreshOrders}
                  >
                    Refresh
                  </Button>
                </div>
                {orders.length === 0 ? (
                  <div className="p-4">
                    <Text size="xs" variant="secondary">
                      No orders yet. Orders appear here once a verified webhook
                      settles them — the browser never marks its own payment as
                      complete.
                    </Text>
                  </div>
                ) : (
                  <ul className="divide-y divide-kumo-line">
                    {orders.map((order) => (
                      <li
                        key={order.id}
                        className="flex items-center justify-between px-4 py-2.5"
                      >
                        <div className="flex items-center gap-2">
                          <Text size="xs" bold>
                            {order.productId}
                          </Text>
                          <Text size="xs" variant="secondary">
                            {order.provider}
                          </Text>
                        </div>
                        <div className="flex items-center gap-2">
                          <Text size="xs">{money(order)}</Text>
                          <Badge
                            variant={
                              order.status === "paid"
                                ? "success"
                                : order.status === "failed"
                                  ? "destructive"
                                  : "secondary"
                            }
                          >
                            {order.status}
                          </Badge>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Surface>
            </div>

            <Surface className="rounded-xl ring ring-kumo-line overflow-hidden flex flex-col min-h-[32rem]">
              <div className="flex items-center justify-between px-4 py-2 border-b border-kumo-line bg-kumo-base">
                <Text size="xs" variant="secondary" bold>
                  /preview/{SITE_ID}
                </Text>
                {ready && <Badge variant="success">Ready</Badge>}
              </div>
              {ready ? (
                <iframe
                  key={previewKey}
                  title="Generated site preview"
                  src={`/preview/${SITE_ID}`}
                  // The preview is sandboxed on top of its own CSP: forms work,
                  // scripts and same-origin access do not.
                  sandbox="allow-forms allow-top-navigation-by-user-activation"
                  className="flex-1 w-full bg-white"
                />
              ) : (
                <div className="flex-1 flex items-center justify-center">
                  <Empty
                    icon={<SparkleIcon size={32} />}
                    title="No site yet"
                    description="Write a brief and click Build site to generate one."
                  />
                </div>
              )}
            </Surface>
          </div>
        </div>
      </div>

      <footer className="border-t border-kumo-line bg-kumo-base">
        <div className="flex justify-center py-3">
          <PoweredByCloudflare href="https://developers.cloudflare.com/agents/" />
        </div>
      </footer>
    </div>
  );
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-screen text-kumo-inactive">
          Loading...
        </div>
      }
    >
      <App />
    </Suspense>
  );
}
