# Vue

> Verified with Vue 3.5.46, `@vue/test-utils` 2.6.0, `@vitejs/plugin-vue` 6.1.1, Vite 8.4.1,
> Vitest 5.1.2, happy-dom 21.0.4 and `@r5n/otp-core` 0.0.0 (packed from this branch at 92e7860)
> on 2026-12-03. Level: executed (12 tests mount the components and simulate typing, backspace, a
> rejected character, paste, autofill, a parent reset, a refused edit, option changes, attribute
> forwarding, unmounting and the verify form); type-checked with `vue-tsc` 3.3.14 on
> TypeScript 6.0.3. Server-side rendering was not executed.

A composable that owns one [controller](../core/api.md#createotpcontroller) per component and
binds it to the template's `<input>` with [`attachOtpInput`](../core/dom-binder.md), and an
`OtpInput` component with `v-model` built on it. No Vue-specific package is needed. Other
frameworks: [recipes index](README.md).

## Install

```sh
bun add @r5n/otp-core
# or
npm i @r5n/otp-core
pnpm add @r5n/otp-core
yarn add @r5n/otp-core
```

## The composable

`src/useOtp.ts`:

```ts
import {
  createOtpController,
  type OtpController,
  type OtpControllerOptions,
  type OtpSnapshot,
} from '@r5n/otp-core';
import { type AttachOptions, attachOtpInput } from '@r5n/otp-core/dom';
import { onBeforeUnmount, onMounted, type ShallowRef, shallowRef } from 'vue';

export interface UseOtp {
  readonly controller: OtpController;
  /** The latest snapshot. Snapshots are frozen and replaced on change, so a shallow ref is enough. */
  readonly snapshot: Readonly<ShallowRef<OtpSnapshot>>;
}

/**
 * Creates a controller for the lifetime of the calling component and binds it to the template
 * ref `input` once mounted. Call it from `setup()` or `<script setup>`.
 */
export function useOtp(
  input: Readonly<ShallowRef<HTMLInputElement | null>>,
  options: OtpControllerOptions,
  attachOptions: AttachOptions = {},
): UseOtp {
  const controller = createOtpController(options);
  const snapshot = shallowRef(controller.getSnapshot());
  const unsubscribe = controller.subscribe(() => {
    snapshot.value = controller.getSnapshot();
  });
  let detach = (): void => {};

  // Mount hooks never run during server-side rendering, so the DOM is touched only in the browser.
  onMounted(() => {
    if (input.value) detach = attachOtpInput(input.value, controller, attachOptions);
  });
  onBeforeUnmount(() => {
    detach();
    unsubscribe();
    controller.destroy();
  });

  return { controller, snapshot };
}
```

- The snapshot is frozen and replaced on every change, so a `shallowRef` is enough: Vue only has to
  notice the new object.
- `attachOtpInput` runs in `onMounted`, which never runs during server-side rendering. The
  controller itself touches no DOM, so creating it in `setup()` is safe on the server (see
  [server-side rendering](../core/concepts.md#server-side-rendering)).
- `onBeforeUnmount` runs the binder's disposer (it removes every listener and restores every
  attribute it changed), unsubscribes and destroys the controller.

## The component

`src/OtpInput.vue`:

```vue
<script setup lang="ts">
import type { OtpCharset } from '@r5n/otp-core';
import { useTemplateRef, watch } from 'vue';
import { useOtp } from './useOtp';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** Accessible name of the input, for example "Verification code". */
    label: string;
    length?: number;
    groups?: readonly number[];
    charset?: OtpCharset | RegExp;
    /** Form field name; read once, when the component mounts. */
    name?: string;
  }>(),
  { length: 6 },
);
const emit = defineEmits<{ complete: [code: string] }>();
const model = defineModel<string>();

const input = useTemplateRef<HTMLInputElement>('input');
const { controller, snapshot } = useOtp(
  input,
  {
    length: props.length,
    groups: props.groups,
    charset: props.charset,
    value: model.value,
    onChange: (value) => {
      model.value = value;
    },
    onComplete: (code) => emit('complete', code),
  },
  { name: props.name },
);

// Reconcile props after the render that changed them. Reporting the snapshot value too reverts
// an optimistic edit when a v-model parent keeps its value.
watch(
  [() => props.length, () => props.groups, () => props.charset, model, () => snapshot.value.value],
  () =>
    controller.update({
      length: props.length,
      groups: props.groups,
      charset: props.charset,
      value: model.value,
    }),
  { flush: 'post' },
);
</script>

<template>
  <div
    class="otp"
    :data-complete="snapshot.isComplete || undefined"
    :data-focused="snapshot.isFocused || undefined"
  >
    <input ref="input" v-bind="$attrs" :aria-label="label" />
    <div class="otp-cells" aria-hidden="true">
      <div
        v-for="slot in snapshot.slots"
        :key="slot.index"
        :data-filled="slot.isFilled || undefined"
        :data-active="slot.isActive || undefined"
        :data-group-end="slot.isLastInGroup || undefined"
      >{{ slot.char }}</div>
    </div>
  </div>
</template>
```

- `defineModel` provides `v-model`. User edits reach the parent through `onChange`; parent values
  reach the controller through `update()`, which never fires `onChange` (see
  [controlled and uncontrolled values](../core/concepts.md#controlled-and-uncontrolled-values)).
  A parent that sets `v-model` to `''` after a wrong code clears the cells silently. `complete`
  is emitted when the watch reports a complete value the parent accepted, after the render, not
  inside the `input` event; a parent that rejects the code does not receive it.
- The `watch` uses `flush: 'post'`, so props are reconciled after the render that changed them.
  [`update()`](../core/api.md#update) may notify subscribers synchronously, so never call it from
  a `computed` or the template.
- Watching the snapshot value as well reverts an edit when the parent keeps its value (a
  `v-model` handler that rejects the change): the next `update({ value })` restores it. Without
  a `v-model` binding the component keeps the value itself.
- `inheritAttrs: false` with `v-bind="$attrs"` sends `aria-invalid`, `aria-describedby`,
  `autofocus`, `required` and other attributes to the real input instead of the wrapper.
- Boolean `data-*` attributes are bound to `flag || undefined`: Vue 3 renders `false` as the
  string `"false"`, while `undefined` removes the attribute.
- `name` and the other attach options are read once, when the component mounts. Change `:key` to
  remount with a different name.
- The binder sets no `aria-*`; the `label` prop is the input's accessible name and the cells are
  `aria-hidden` (see [accessibility](../core/dom-binder.md#accessibility)).

## Usage

`src/VerifyForm.vue`:

```vue
<script setup lang="ts">
import { ref } from 'vue';
import OtpInput from './OtpInput.vue';

const code = ref('');
const status = ref('');
const invalid = ref(false);

async function verify(value: string): Promise<void> {
  const response = await fetch('/api/verify', {
    method: 'POST',
    body: new URLSearchParams({ code: value }),
  });
  invalid.value = !response.ok;
  status.value = response.ok ? 'Verified.' : 'That code did not work. Try again.';
  if (!response.ok) code.value = '';
}
</script>

<template>
  <form @submit.prevent="verify(code)">
    <OtpInput
      v-model="code"
      label="Verification code"
      name="code"
      :groups="[3, 3]"
      :aria-invalid="invalid || undefined"
      aria-describedby="otp-status"
      @complete="verify"
    />
    <p id="otp-status" role="status">{{ status }}</p>
    <button type="submit" :disabled="code.length < 6">Verify</button>
  </form>
</template>
```

- `@complete` fires once per different complete code: typing, paste and SMS autofill all end
  there. The submit button covers users who prefer to confirm explicitly.
- After a wrong code the form clears `code`, marks the input `aria-invalid` and announces the
  message in a `role="status"` region; focus stays in the input. More form patterns:
  [web forms](web-forms.md). Autofill and the Web OTP API: [SMS and autofill](sms-and-autofill.md).

## Styling

The component renders the shared markup (`.otp`, `.otp-cells`, `data-active`, `data-filled`,
`data-complete`); use the stylesheet from [styling the cells](../core/dom-binder.md#styling-the-cells).
It works as a global stylesheet or inside `<style scoped>` in `OtpInput.vue`, because every
element it targets is rendered by that component.

## Pitfalls

- Do not create the controller in a `computed` or recreate it when props change: one controller
  per component instance, reconciled with `update()`.
- Changing `length` without `groups` (or the reverse) in separate ticks can briefly produce an
  invalid pair; `update()` then throws a `RangeError`. Change them in the same tick (Vue's
  post-flush watcher sees both).
- With `exactOptionalPropertyTypes`, `vue-tsc` rejects an explicit `undefined` for optional props
  such as `:groups="undefined"`; omit the prop instead.
- In tests, Vue renders asynchronously: `await nextTick()` after dispatching events, and mount
  with `attachTo: document.body` so that `focus()` works.
