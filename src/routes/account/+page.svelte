<script lang='ts'>
  import { enhance } from '$app/forms';
  import type { PageServerData } from './$types';
  import { Button } from '$lib/components/ui/button';

  let { data }: { data: PageServerData } = $props();
</script>

<h1>Hi, {data.user.name}!</h1>
<p>Your user ID is {data.user.id}.</p>
<form method="post" action="?/signOut" use:enhance>
  <Button type="submit" variant="destructive">Sign out</Button>
</form>
