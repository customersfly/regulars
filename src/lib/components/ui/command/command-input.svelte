<script lang="ts">
  import { Command as CommandPrimitive } from 'bits-ui';
  import * as InputGroup from '#lib/components/ui/input-group/index.js';
  import SearchIcon from '@lucide/svelte/icons/search';
  import { cn } from '#lib/utils.js';

  let {
    ref = $bindable(null),
    class: className,
    value = $bindable(''),
    ...restProps
  }: CommandPrimitive.InputProps = $props();
</script>

<div data-slot="command-input-wrapper" class="p-1 pb-0">
  <!-- `dark:bg-background` is not a repeat: it beats the group's own 30% dark
       wash, which left the placeholder at 4.24:1 on the card behind it. -->
  <InputGroup.Root
    class="h-11 rounded-xl border-2 border-input bg-background shadow-none *:data-[slot=input-group-addon]:pl-3 dark:bg-background"
  >
    <CommandPrimitive.Input
      {value}
      data-slot="command-input"
      class={cn(
        'w-full text-small outline-hidden disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...restProps}
    >
      {#snippet child({ props })}
        <InputGroup.Input {...props} bind:value bind:ref />
      {/snippet}
    </CommandPrimitive.Input>
    <InputGroup.Addon>
      <SearchIcon class="size-4 shrink-0 opacity-50" />
    </InputGroup.Addon>
  </InputGroup.Root>
</div>
