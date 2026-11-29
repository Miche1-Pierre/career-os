/**
 * Translator type for the shared, client-safe code of `src/lib` (see docs/I18N.md). A lib function that produces text
 * takes a translator for its namespace instead of writing French: the caller passes `useTranslations("server.lib.kit")`
 * in a component, or `await serverT("server.lib.kit", locale)` on the server. Types only: nothing is imported at runtime.
 */
import type { _Translator, NamespaceKeys, NestedKeyOf } from "next-intl";
import type messages from "../../messages/fr/index";

type Messages = typeof messages;
/** Any namespace of the messages ("common", "server.lib.kit"…). */
export type MessageNamespace = NamespaceKeys<Messages, NestedKeyOf<Messages>>;
/** What `useTranslations(namespace)` and `serverT(namespace)` return. */
export type Translator<N extends MessageNamespace> = _Translator<Messages, N>;
