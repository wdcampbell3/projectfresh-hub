<script lang="ts">
  import { onMount } from "svelte"
  import { page } from "$app/stores"
  import { isMobileDevice } from "$lib/mobileDetect"
  import { mobileGamePaths } from "$lib/mobileGames"

  let isMobile = $state(false)

  onMount(() => {
    const checkMobile = () => (isMobile = isMobileDevice())

    checkMobile()

    // Re-check on resize
    window.addEventListener("resize", checkMobile)
    return () => window.removeEventListener("resize", checkMobile)
  })
</script>

<!-- The homepage and mobile games work on phones; the desktop games are blocked -->
{#if isMobile && $page.url.pathname !== "/" && !mobileGamePaths.includes($page.url.pathname)}
  <div
    class="fixed inset-0 z-50 flex flex-col"
    style="background-color: #fffdef;"
  >
    <!-- Purple Header -->
    <div
      class="w-full py-8 px-4 text-center"
      style="background-color: #660460;"
    >
      <div class="text-5xl mb-4">🎮</div>
      <h1 class="text-3xl font-bold text-white mb-2">Dougie's Game Hub</h1>
      <p class="text-lg text-white/90 italic">
        Vibe Coded—100% AI Chat-Prompted—Game Experiments!
      </p>
    </div>

    <!-- Content Area -->
    <div class="flex-1 flex items-center justify-center p-6">
      <div class="card bg-white shadow-xl max-w-md w-full">
        <div class="card-body text-center">
          <div class="text-4xl mb-4">💻</div>
          <h2 class="text-2xl font-bold mb-2" style="color: #660460;">
            Playable on Desktop Only
          </h2>
          <p class="text-gray-600">
            These games need a keyboard plus a mouse or trackpad. Open this page
            on a laptop or desktop computer to play!
          </p>
          <div class="divider"></div>
          <a
            href="/"
            class="btn text-white border-none"
            style="background-color: #660460;">← See all the games</a
          >
        </div>
      </div>
    </div>
  </div>
{/if}
