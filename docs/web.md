# Public web research in Vela

For research without file edits, choose **Ask** and select **Search first** from the globe beside the model picker. Put the public topic in the first sentence or paste a direct page URL. Vela remembers the globe setting across projects in the same app profile. A change affects the next message. **Stop** interrupts a running request but cannot recall a query already sent.

| Web access | What happens |
| --- | --- |
| **Automatic** | The default. When project tools are available, the model can request a search or read an eligible public page. Vela may answer a self-contained question directly without tools. |
| **Search first** | Before the first model response, Vela tries the first eligible link or searches for the public topic it identified. If it cannot identify either, it skips the lookup. |
| **Offline** | Vela disables its search and page-reading tools. Select a local GGUF model as well to keep inference on this computer. |

**Chat** gives a direct response without web or file tools. **Ask** can use project files and web tools but cannot stage edits. In editing modes, web research may inform a proposed change.

**Offline controls the web tools only.** An API model still contacts its configured endpoint after confirmation. The endpoint can receive your prompt, relevant project files, conversation context and any web evidence included in the model input. The [model configuration](../README.md) is separate. Opening a link yourself also uses your browser and its normal settings.

## Try a documentation lookup

Try this prompt in **Ask** with **Search first**.

> React useEffect cleanup. Open the official React reference, explain when cleanup runs and link the section you used.

For a known source, paste its public URL. For example, ask Vela to read the [MDN container queries guide](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries) and explain when to use a container query in a sidebar.

**Jump to a section.** Paste the full URL including a heading such as `#examples`. The reader requests the page without the fragment, then looks for the matching HTML section locally. For Markdown, it uses words from the fragment to find a passage. Search results can also be scanned locally for the original search terms. The model still receives the original message, including any fragment you typed.

Expand **Web search** or **Open page** in the activity list to inspect the query, URL or failure. Expand **pages read · sources** below the reply. **Search result** means a title and snippet were available. **Page read** means the reader fetched the page and extracted text. The model may have received only a short excerpt. Check the original source for exact wording, dates and version requirements. The desktop app asks before opening a link in your browser.

## Return to a source

For an exact version, paste the public documentation URL including its version query. Vela preserves balanced parentheses in links and uses the fetched title when available. It can filter signed or private links from activity and reject a redirect to one. This display filter leaves the original saved conversation in place. Keep credentials and private URLs out of prompts.

The [standalone Try check](studio.md#try-a-specific-interaction) is always local, including when **Search first** is selected.

After a reply with an **Open page** entry, ask **Which source says that?** Vela can list the public pages it read for that exchange from the same thread, including offline. This uses saved links and makes no new lookup. Search snippets and pages without readable text do not qualify. A list of pages cannot establish which sentence a particular page supports.

On a long manual, specify the method name and version alongside the URL. Vela can use them locally to pick useful sections and to order versions of the same link. When several pages are read, Vela tries to preserve short excerpts with exact URLs if the model input has to shrink. Large replies can still omit context. Open the source itself to confirm details.

## What Vela can send

- **One search topic per message.** Vela selects up to 14 terms from the first sentence of the first nonempty line of your request, in their original order. It drops common filler words. The model can ask for this search once. It cannot change the wording, reorder terms or add text it found in files, project memory, earlier replies or web pages.
- **URLs take precedence.** A visible web address disables keyword search for that message. Use a full public HTTP or HTTPS URL on its own line. Vela can open links from your request, returned search results and up to seven links offered by a page on the same origin. Redirects undergo a separate check. The first occurrence of a page URL determines its section hint. To revisit a different section, paste its URL in a new message.
- **Mixed requests may lose detail.** Vela excludes preview-selection metadata and removes fenced and inline code. When the first sentence looks like a path, credential, account name, code or identifier, it may retain only familiar technology names or skip searching entirely. For a missed lookup, try a separate short message such as “CSS container queries” or “Fastify release notes”. Check the activity list to see what ran.

**Use Offline for confidential work.** These filters cannot identify every private detail in ordinary prose. A local model can still use the network when web access is enabled. Keep private names, signed URLs, credentials and logs out of public requests. The conversation retains tool details and source links locally.

## Where information goes

| Destination | Data sent and purpose |
| --- | --- |
| [Mwmbl](https://developer.mwmbl.org/) | General search terms. The anonymous API lists one request per second and 1,000 per month per IP. Shared networks can reach the limit sooner. |
| [MDN](https://developer.mozilla.org/) | Browser and web-development queries can also go to MDN to prioritize reference pages. |
| [Wikipedia](https://en.wikipedia.org/) | Search terms when other sources return no usable results, or the topic following a leading "Wikipedia" request. |
| [React](https://react.dev/llms.txt), [Next.js](https://nextjs.org/docs/llms.txt) or [Vite](https://vite.dev/llms.txt) | For matching queries, Vela can fetch a fixed public documentation index and rank links locally. The index request omits the query. General search can still receive it. |
| Public page hosts | The requested path and query string, including any public redirect destinations. Sites and search providers can see the connecting IP address. |

Vela keeps the fixed public React, Next.js and Vite indexes in memory for up to ten minutes. This cache excludes queries and visited page content. General search runs alongside the official lookup. Once Vela finds a strong official match it waits up to 550 ms longer for general results, so slower sources can be absent.

## How sources fit into a conversation

Vela keeps complete source addresses in search results. When space runs low, it can omit a snippet, shorten a title or leave out an entire result. When reading a page, Vela reserves room for its address and an excerpt before adding navigation links. In a long conversation it can shorten the file list to make space for the page you asked it to read. A search result alone does not establish what is on the page. Check the source links before relying on an answer.

## Limits and review

- Each turn allows up to five web actions, including failed attempts. One search can contact multiple providers and returns up to seven results. Timeouts, quotas and weak matches can leave gaps.
- The reader uses anonymous GET requests over HTTP on port 80 or HTTPS on port 443. It checks every DNS answer before connecting to an approved address, repeats this check on redirects and rejects private, local and special-purpose IP ranges. It sends no browser cookies or sign-in credentials. Prefer HTTPS.
- Each page request allows up to four redirects and has a 12-second network deadline. The page reader limits both transferred and decompressed bodies to 2 MiB. It extracts static text without running scripts. JavaScript-only pages, login screens, PDFs and large documents may yield little or no usable evidence.
- Keyword matching scans up to 160,000 characters and can miss the intended passage. A missing HTML anchor falls back to the opening text. Excerpts can omit material, and Vela limits the list of long links to leave room for the passage.
- Treat retrieved content as untrusted. Verify instructions and review generated edits before applying them. Before commercial distribution, review the licenses and attribution requirements of any material you intend to reuse. [Mwmbl’s terms](https://developer.mwmbl.org/terms/) distinguish API use from rights in search results and identify a noncommercial license for contributed content. Replace unreviewed material with your own implementation or obtain suitable rights.

## Live checks on 21 December 2026 UTC

Vela opened the public [React useEffect parameters](https://react.dev/reference/react/useEffect#parameters) and [MDN container query guide](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries#using_container_size_queries) through the same URL reader the agent uses. Both reads returned a source receipt and text containing the targeted term. These direct-link checks did not test a model's answer or search rankings.

## Live checks on 19 December 2026 UTC

Six public queries each returned seven results with a title, URL and nonempty snippet. These checks exercised the search and reading functions directly, without a model. Rankings and availability can change. The providers often omit publication dates.

| Query | First result observed | Reader check |
| --- | --- | --- |
| React useEffect cleanup | [React useEffect](https://react.dev/reference/react/useEffect.md) | Extracted Markdown |
| CSS container queries | [MDN container queries](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries) | Extracted HTML text |
| Wikipedia Paris | [Paris](https://en.wikipedia.org/wiki/Paris) | Search only |
| TypeScript satisfies operator | [freeCodeCamp guide](https://www.freecodecamp.org/news/typescript-satisfies-operator/) | Search only |
| Next.js route handlers | [Next.js route handlers](https://nextjs.org/docs/app/getting-started/route-handlers) | Search only |
| Vite build | [Vite production builds](https://vite.dev/guide/build.md) | Search only |

## Offline verification

The [agent test](../test/web-agent5.test.mjs) ran both **Automatic** and **Search first** with a scripted model and simulated websites. The requested section appeared after 50,000 characters on a page with six long links. Both runs delivered the passage and opened one permitted reference. The reader sent neither the fragment nor the private prompt and file markers to the simulated host. It blocked a link to another host and an invented query string. This test checks what the agent receives and sends. It does not measure model accuracy.

Run the web tests from the source directory without contacting any website.

```sh
node --test test/web*.test.mjs
```
