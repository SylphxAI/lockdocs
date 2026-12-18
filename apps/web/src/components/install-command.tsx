import { createSignal, For, onMount, Show } from "solid-js";
import { ArrowUpRight, Terminal } from "lucide-solid";
import { CopyButton } from "@/components/copy-button";
import { pypiUrl } from "@/lib/install";
import { useSiteLanguage } from "@/lib/site-language";
import "./install-command.css";

const options = [
  { tool: "npx", command: "npx -y @sylphx/lockdocs setup" },
  { tool: "uvx", command: "uvx lockdocs setup" },
  { tool: "pip", command: "pip install lockdocs" },
] as const;

export function InstallCommand() {
  const { text } = useSiteLanguage();
  let group!: HTMLDivElement;
  const [selected, setSelected] = createSignal<(typeof options)[number]>(options[0]);
  // A native radio can change while the hydration bundle is still loading.
  onMount(() => {
    const tool = group.querySelector<HTMLInputElement>("input:checked")?.value;
    setSelected(options.find(option => option.tool === tool) ?? options[0]);
  });
  return <section class="install-card" aria-label={text("Install Lockdocs", "安裝 Lockdocs")}>
    <div class="install-tools">
      <div class="install-options" role="radiogroup" ref={group} aria-label={text("Install method", "安裝方式")}>
        <For each={options}>{option => <label>
          <input class="sr-only" type="radio" name="install-method" value={option.tool}
            checked={selected() === option} onChange={() => setSelected(option)}/>
          <span>{option.tool}</span>
        </label>}</For>
      </div>
      <a href={pypiUrl}>PyPI <ArrowUpRight size={12} aria-hidden="true"/></a>
    </div>
    <div class="install-command">
      <Terminal size={16} aria-hidden="true"/>
      <div class="install-code">
        <For each={options}>{option => <code data-tool={option.tool}>{option.command}</code>}</For>
      </div>
      <Show when={selected()} keyed>{option => <CopyButton value={option.command} label={text("Copy install command", "複製安裝指令")} analytics={{ surface: "home_install", command_kind: option.tool }}/>}</Show>
    </div>
  </section>;
}
