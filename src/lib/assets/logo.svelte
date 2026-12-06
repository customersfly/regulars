<script lang="ts">
  interface Props {
    class?: string;
    /**
     * One colour, the caller's `currentColor`: the lamp on a charcoal block, grey
     * on a guest page. Without it the mark picks its own colours from the theme.
     */
    mono?: boolean;
  }

  let { class: className, mono = false }: Props = $props();

  // The plane's outer edge, then the two panels its linework leaves open. The
  // panels start from an absolute point, so they draw alone (the amber inside)
  // or after the edge (the holes in the linework).
  const EDGE =
    'M 7693 5085 c -35 -8 -67 -17 -73 -20 -6 -4 -61 -19 -123 -35 -61 -16 -152 -42 -202 -59 -104 -34 -287 -84 -395 -107 -41 -9 -107 -29 -146 -45 -40 -15 -112 -35 -160 -44 -49 -10 -105 -24 -124 -32 -19 -8 -80 -25 -135 -38 -55 -13 -125 -33 -154 -45 -69 -27 -233 -74 -387 -110 -66 -16 -144 -38 -174 -50 -29 -11 -105 -32 -169 -45 -64 -13 -147 -33 -186 -44 -38 -12 -108 -31 -155 -45 -47 -13 -112 -33 -145 -44 -108 -37 -259 -80 -340 -97 -44 -10 -108 -28 -141 -40 -34 -13 -106 -32 -160 -43 -202 -41 -284 -107 -284 -228 0 -98 32 -127 310 -282 276 -153 301 -167 397 -227 104 -64 132 -102 133 -175 0 -19 9 -80 20 -135 11 -55 29 -189 39 -297 46 -462 154 -511 556 -250 197 129 220 134 326 79 147 -77 469 -261 520 -298 50 -35 191 -98 236 -105 116 -17 226 90 303 296 18 50 172 385 236 515 29 61 67 151 82 200 16 50 51 135 77 190 26 55 62 132 81 172 19 39 34 74 34 77 0 3 13 27 29 53 16 27 39 72 51 102 12 30 46 104 77 165 54 109 101 217 150 346 13 35 28 69 33 75 33 40 212 422 222 472 32 171 -61 241 -259 198 z';
  const PANELS =
    'M 7250 4389 c 10 -17 -2 -47 -76 -197 -48 -97 -123 -251 -167 -342 -44 -91 -109 -223 -144 -295 -63 -130 -98 -212 -135 -315 -48 -138 -187 -420 -226 -462 -45 -48 -135 -23 -317 89 -22 14 -83 50 -135 80 -52 31 -108 67 -125 81 -130 109 -251 102 -395 -24 -178 -155 -220 -134 -220 112 0 181 10 200 150 269 41 21 106 57 145 80 38 23 97 56 130 73 33 16 98 54 145 82 47 29 112 67 145 85 33 17 92 51 130 75 39 23 95 57 125 75 30 18 114 69 185 115 206 131 286 180 349 212 32 16 95 53 140 82 73 47 158 97 226 133 36 18 58 16 70 -8 z m -1005 -150 c 12 -19 -38 -59 -132 -105 -52 -26 -126 -67 -166 -93 -40 -25 -106 -66 -147 -90 -41 -24 -97 -57 -125 -74 -27 -17 -109 -63 -182 -102 -72 -40 -144 -81 -160 -93 -91 -65 -179 -63 -281 7 -31 21 -79 50 -107 64 -108 54 -109 91 -4 118 35 9 145 43 244 76 276 92 435 142 490 153 28 6 95 26 151 45 56 19 112 35 125 35 13 0 69 16 124 35 103 35 159 43 170 24 z';
</script>

<!--
  The paper plane. On a light ground it is drawn in the ink with the lamp inside;
  in dark mode the linework itself is the lamp and nothing fills it. `mono` hands
  the colour to the parent for grounds that are not the page's: `text-primary` on
  a charcoal block, grey on a guest page. It is never amber lines on cream. See
  docs/decisions.md, "The mark is lit from inside".
-->
<svg
  class={[!mono && 'text-foreground dark:text-primary', className]}
  viewBox="99 13.4 713 713"
  role="img"
  xmlns="http://www.w3.org/2000/svg"
>
  <title>CustomersFly logo</title>
  <g transform="translate(0,648) scale(0.1,-0.1)">
    {#if !mono}
      <!-- Stroked so the amber runs under the linework and no ground shows between. -->
      <path
        class="fill-primary stroke-primary dark:hidden"
        stroke-width="80"
        stroke-linejoin="round"
        d={PANELS}
      />
    {/if}
    <path fill="currentColor" d="{EDGE} {PANELS}" />
  </g>
  <g stroke="currentColor" stroke-linecap="round">
    <line x1="357.1" y1="286.3" x2="127.6" y2="414.6" stroke-width="24.9" />
    <line x1="580.1" y1="435.1" x2="368.8" y2="589.5" stroke-width="23.9" />
    <line x1="294.5" y1="457.2" x2="133.3" y2="546.0" stroke-width="26.3" />
  </g>
</svg>
