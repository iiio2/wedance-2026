<script setup lang="ts">
/**
 * Email + password auth modal, styled in the 2026 V3 tropical aesthetic
 * (design-system Field / Input / Button on the cream background). Modes: Login
 * (email + password), Register (name + email + password only), and Recovery
 * (magic-link "forgot password").
 *
 * Register is intentionally near-instant: it collects ONLY name, email, and
 * password. Dance styles / role / city are NOT asked here — they belong to a
 * later onboarding step. The register tRPC procedure keeps those params
 * optional, so callers that already collected them via their own onboarding
 * (e.g. the festival page) may still pass them through `prefill`; the modal
 * forwards prefilled values but never renders inputs for them.
 *
 * Recovery ("Forgot password?") reuses the existing magic-link plumbing: it
 * calls auth.requestMagicLink with purpose='recovery'; the emailed link points
 * to /auth/verify?token=…&mode=reset which shows a "set new password" form.
 * An unregistered email gets no email; the view says so and offers sign-up
 * instead (register already reveals "Email already in use", so this exposes
 * nothing new).
 */
import { LoginSchema, RecoverySchema, RegisterSchema } from '#shared/validation'
import { friendlyError } from '~/lib/friendlyError'

const props = defineProps<{
  open: boolean
  action: string
  prefill?: { name?: string; email?: string; danceStyles?: string[]; role?: 'lead' | 'follow' | 'both'; city?: string }
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const { login, register, requestMagicLink } = useAuth()

const headlines: Record<string, string> = {
  signin: 'Sign in to WeDance',
  going: 'Join to save your workshop plan',
  profile: 'Join to view dancer profiles',
  share: 'Join to share your plan',
  save: 'Join to save your plan',
  dashboard: 'Join to make your dance plan',
  meet: 'Join to meet dancers going out',
  onboarding: 'Almost there! Join to start discovering',
  partner: 'Join to find a dance partner',
  social: 'Join the community',
  booking: 'Make your WeDance account',
  connect: 'Sign in to connect the app',
  share_group: 'Join to share a local group',
}

type Mode = 'login' | 'register' | 'recovery'

/** The two ways in, side by side. */
const AUTH_TABS = [
  { value: 'register', label: 'Join', testid: 'auth-tab-join' },
  { value: 'login', label: 'Sign in', testid: 'auth-tab-signin' },
] as const

/** Why this popup opened ("Join to make your dance plan"); null = the tabs say it all. */
const joinReason = computed(() => (props.action === 'signin' ? null : headlines[props.action] ?? null))
const LOGIN_REASON = 'Welcome back'
// Size the heading for both tabs so a wrapped title keeps the shared fields in place.
const reason = computed(() => (joinReason.value ? (isRegister.value ? joinReason.value : LOGIN_REASON) : null))
const otherReason = computed(() => (joinReason.value ? (isRegister.value ? LOGIN_REASON : joinReason.value) : null))

// signin action → start in login mode; every other action is a "join" prompt →
// start in register mode. The user can flip to recovery via "Forgot password?".
const mode = ref<Mode>('login')
const isRegister = computed(() => mode.value === 'register')
const isRecovery = computed(() => mode.value === 'recovery')

const form = reactive({
  name: '',
  email: '',
  password: '',
})

const error = ref('')
const loading = ref(false)
const showPassword = ref(false)

// Recovery sub-state: after requestMagicLink we replace the email input with
// either a "check your email" confirmation or a "no account" prompt.
const recoveryResult = ref<'sent' | 'no-account' | null>(null)

// Track whether the name was pre-filled from onboarding — hide it in the form.
const hasPrefillName = ref(false)

// Focus management (accessibility): Input is a component, so focus by id.
function focusById(id: string) {
  nextTick(() => document.getElementById(id)?.focus())
}

// Login and register share the inputs above; `authForm` is whichever is showing.
// A prefilled name has no visible input, so register falls back to it.
const loginForm = reactive(useFormValidation(LoginSchema, form))
const registerForm = reactive(useFormValidation(RegisterSchema, () => ({
  ...form,
  name: form.name.trim() || props.prefill?.name || '',
})))
const authForm = computed(() => (isRegister.value ? registerForm : loginForm))
const recoveryForm = reactive(useFormValidation(RecoverySchema, form))

function resetValidation() {
  loginForm.reset()
  registerForm.reset()
  recoveryForm.reset()
}

function resetForm() {
  form.name = ''
  form.email = ''
  form.password = ''
  error.value = ''
  showPassword.value = false
  recoveryResult.value = null
  recoveryMinHeight.value = null
  hasPrefillName.value = false
  resetValidation()
}

function applyPrefill() {
  if (!props.prefill) return
  if (props.prefill.name) { form.name = props.prefill.name; hasPrefillName.value = true }
  if (props.prefill.email) form.email = props.prefill.email
}

watch(() => props.open, (open) => {
  if (!open) {
    resetForm()
  } else {
    // signin → login; any "join" action → register.
    mode.value = props.action === 'signin' || props.action === 'connect' ? 'login' : 'register'
    applyPrefill()
  }
})

function switchMode(next: Mode) {
  mode.value = next
  error.value = ''
  recoveryResult.value = null
  resetValidation()
}

// Recovery is shorter than Sign in. Keep the window at the height it had when
// "Forgot password?" was clicked, so it doesn't shrink and jump, and stays
// that height through the result messages and back to Sign in.
const authFormEl = ref<HTMLFormElement>()
const recoveryMinHeight = ref<number | null>(null)

function openRecovery() {
  recoveryMinHeight.value = authFormEl.value?.closest('[role="dialog"]')?.getBoundingClientRect().height ?? null
  switchMode('recovery')
  // Move focus to the recovery email input once it renders.
  focusById('recovery-email')
}

function backToLogin() {
  switchMode('login')
  focusById('auth-email')
}

async function handleSubmit() {
  error.value = ''

  if (isRegister.value) {
    const result = registerForm.validate()
    if (!result.success) return
    await submitWith(async () => {
      // Fast register: name + email + password only. Dance styles / role /
      // city are forwarded ONLY when a caller pre-filled them from its own
      // onboarding — the modal never collects them itself.
      await register({
        ...result.data,
        danceStyles: props.prefill?.danceStyles ?? [],
        role: props.prefill?.role,
        city: props.prefill?.city,
      })
      emit('update:open', false)
      // New users go to onboarding (the intent picker). Existing users (login)
      // never do.
      await navigateTo('/onboarding')
    })
  } else {
    const result = loginForm.validate()
    if (!result.success) return
    await submitWith(async () => {
      await login(result.data)
      emit('update:open', false)
    })
  }
}

async function submitWith(action: () => Promise<void>) {
  loading.value = true
  try {
    await action()
  } catch (e: any) {
    error.value = friendlyError(e)
  } finally {
    loading.value = false
  }
}

const recoveryTitle = computed(() => {
  if (recoveryResult.value === 'sent') return 'Check your email'
  if (recoveryResult.value === 'no-account') return 'No account found'
  return 'Forgot your password?'
})

const recoveryDescription = computed(() => {
  if (recoveryResult.value === 'sent') return 'We sent you a password reset link. Click it to set a new password.'
  if (recoveryResult.value === 'no-account') return 'We couldn\'t find an account with that email.'
  return 'Enter your email and we\'ll send you a link to reset your password.'
})

// Keep the typed email when switching modes (switchMode never clears `form`).
function registerInstead() {
  switchMode('register')
  focusById(hasPrefillName.value ? 'auth-email' : 'auth-name')
}

function tryAnotherEmail() {
  recoveryResult.value = null
  focusById('recovery-email')
}

async function handleRecovery() {
  error.value = ''

  const result = recoveryForm.validate()
  if (!result.success) return

  loading.value = true
  try {
    // Send a password-reset magic link — only to an existing account.
    const res = await requestMagicLink({ ...result.data, purpose: 'recovery' })
    recoveryResult.value = res.accountExists === false ? 'no-account' : 'sent'
  } catch (e: any) {
    error.value = friendlyError(e)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <!-- Full screen on phones (it scrolls, so the keyboard never hides a field or the button); a centred window from sm up. -->
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent
      class="flex flex-col left-0 top-0 translate-x-0 translate-y-0 h-dvh max-w-none overflow-y-auto overscroll-contain rounded-none sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:h-auto sm:max-h-[90dvh] sm:max-w-md sm:overflow-hidden sm:rounded-lg border-0 p-0 gap-0 [&>button]:top-4 [&>button]:right-4 bg-background text-foreground font-display"
      :style="isRecovery && recoveryMinHeight ? { minHeight: `${recoveryMinHeight}px` } : undefined"
    >
      <!-- Join / Sign in: real tabs across the top. The open one sits on the form's
           background with a red top edge; the other is shaded behind it. The
           last cell keeps the close button clear of the tabs. -->
      <Tabs
        v-if="!isRecovery"
        class="shrink-0"
        :model-value="isRegister ? 'register' : 'login'"
        @update:model-value="(v: string | number) => switchMode(v as Mode)"
      >
        <TabsList aria-label="Join or sign in" class="flex h-auto w-full rounded-none bg-transparent p-0">
          <TabsTrigger
            v-for="t in AUTH_TABS"
            :key="t.value"
            :value="t.value"
            class="flex-1 rounded-none border-t-4 border-b border-transparent border-b-border bg-muted px-4 py-4 font-sans text-base font-bold text-muted-foreground hover:text-foreground data-[state=active]:border-t-primary data-[state=active]:border-b-transparent data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-none"
            :data-testid="t.testid"
          >
            {{ t.label }}
          </TabsTrigger>
          <span class="w-14 shrink-0 self-stretch border-b border-border bg-muted" aria-hidden="true" />
        </TabsList>
      </Tabs>
      <!-- Recovery: the accent bar instead of the tabs. -->
      <div v-else class="h-1.5 shrink-0 bg-primary" />

      <div
        class="flex flex-col sm:min-h-0 sm:flex-1"
        :class="isRecovery ? 'flex-1' : 'min-h-[25rem] sm:min-h-0'"
      >
        <!-- ============================ RECOVERY ============================
             Same shape as Join / Sign in: the content scrolls, the buttons stay
             pinned at the bottom. -->
        <form v-if="isRecovery" class="flex flex-1 flex-col sm:min-h-0" novalidate @submit.prevent="!recoveryResult && handleRecovery()">
          <div class="flex flex-1 flex-col gap-4 px-6 pt-5 pb-1 sm:overflow-y-auto">
            <DialogHeader class="text-left space-y-1">
              <div class="text-eyebrow uppercase tracking-[0.3em] font-bold text-secondary">
                Account recovery
              </div>
              <DialogTitle class="text-2xl leading-tight text-foreground font-display">
                {{ recoveryTitle }}
              </DialogTitle>
              <DialogDescription class="text-muted-foreground font-sans">
                {{ recoveryDescription }}
              </DialogDescription>
            </DialogHeader>

            <!-- Ask for the email -->
            <template v-if="!recoveryResult">
              <Field id="recovery-email" label="Email" :error="recoveryForm.errors.email">
                <Input
                  v-model="form.email"
                  type="email"
                  placeholder="you@example.com"
                  autocomplete="email"
                  required
                  v-bind="recoveryForm.fieldAttrs('email', 'recovery-email-error')"
                />
              </Field>

              <p v-if="error" class="text-sm font-bold text-destructive font-sans">
                {{ error }}
              </p>
            </template>

            <!-- No account for that email: point to sign-up instead -->
            <div
              v-else-if="recoveryResult === 'no-account'"
              role="status"
              class="rounded-2xl px-4 py-4 text-sm bg-white border border-border text-foreground font-sans"
            >
              There's no WeDance account for <span class="font-bold">{{ form.email.trim() }}</span>.
              Check the spelling, or create a free account with this email.
            </div>

            <!-- Link sent -->
            <div
              v-else
              role="status"
              class="rounded-2xl px-4 py-4 text-sm bg-white border border-success/33 text-foreground font-sans"
            >
              A password reset link is on its way to <span class="font-bold">{{ form.email.trim() }}</span>.
              The link expires in 15 minutes.
            </div>
          </div>

          <!-- Pinned buttons -->
          <div class="shrink-0 space-y-3 px-6 pt-4 pb-6">
            <Button v-if="!recoveryResult" type="submit" variant="pill" size="lg" class="w-full px-5 font-sans" :loading="loading">
              {{ loading ? 'Sending…' : 'Send me a reset link' }}
            </Button>
            <Button
              v-else-if="recoveryResult === 'no-account'"
              type="button"
              variant="pill"
              size="lg"
              class="w-full px-5 font-sans"
              @click="registerInstead"
            >
              Create an account
            </Button>

            <p class="text-center text-sm text-muted-foreground font-sans">
              <template v-if="recoveryResult === 'no-account'">
                <Button type="button" variant="link" class="h-auto p-0 font-bold underline" @click="tryAnotherEmail">
                  Try another email
                </Button>
                <span class="mx-2" aria-hidden="true">·</span>
              </template>
              <Button type="button" variant="link" class="h-auto p-0 font-bold underline" @click="backToLogin">
                Back to login
              </Button>
            </p>
          </div>
        </form>

        <form v-else ref="authFormEl" class="flex flex-1 flex-col sm:min-h-0" novalidate @submit.prevent="handleSubmit">
          <div class="flex flex-1 flex-col gap-4 px-6 pt-6 pb-1 sm:overflow-y-auto">
            <DialogHeader :class="reason ? 'text-left' : 'sr-only'">
              <DialogTitle v-if="reason" class="grid text-2xl leading-tight text-foreground font-display">
                <span class="col-start-1 row-start-1">{{ reason }}</span>
                <span class="invisible col-start-1 row-start-1" aria-hidden="true">{{ otherReason }}</span>
              </DialogTitle>
              <DialogTitle v-else>
                {{ isRegister ? 'Join WeDance' : 'Sign in to WeDance' }}
              </DialogTitle>
              <DialogDescription class="sr-only">
                {{ isRegister ? 'Create your account with email and password.' : 'Enter your email and password.' }}
              </DialogDescription>
            </DialogHeader>

            <!-- Name (register only, unless prefilled) comes first, as people expect.
                 On Sign in it stays in the layout, invisible, inert and moved to the
                 end, so both tabs are the same height and switching never resizes
                 the window or moves the tabs. -->
            <Field
              v-if="!hasPrefillName"
              id="auth-name"
              label="Name"
              :error="registerForm.errors.name"
              :class="isRegister ? '' : 'invisible order-last'"
              :inert="!isRegister"
              :aria-hidden="isRegister ? undefined : 'true'"
            >
              <Input
                v-model="form.name"
                placeholder="Your name"
                autocomplete="name"
                v-bind="registerForm.fieldAttrs('name', 'auth-name-error')"
              />
            </Field>

            <!-- Email -->
            <Field id="auth-email" label="Email" :error="authForm.errors.email">
              <Input
                v-model="form.email"
                type="email"
                placeholder="you@example.com"
                autocomplete="email"
                required
                v-bind="authForm.fieldAttrs('email', 'auth-email-error')"
              />
            </Field>

            <!-- Password -->
            <Field id="auth-password" :error="authForm.errors.password">
              <div class="flex items-center justify-between">
                <Label for="auth-password">Password</Label>
                <Button
                  v-if="!isRegister"
                  type="button"
                  variant="link"
                  class="h-auto p-0 text-xs font-bold underline font-sans"
                  @click="openRecovery"
                >
                  Forgot password?
                </Button>
              </div>
              <div class="relative">
                <Input
                  v-model="form.password"
                  :type="showPassword ? 'text' : 'password'"
                  :placeholder="isRegister ? 'At least 8 characters' : 'Your password'"
                  :autocomplete="isRegister ? 'new-password' : 'current-password'"
                  required
                  class="pr-16"
                  v-bind="authForm.fieldAttrs('password', 'auth-password-error')"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="absolute right-1 top-1/2 -translate-y-1/2 px-3 text-xs font-bold uppercase tracking-wider text-secondary font-sans"
                  :aria-pressed="showPassword"
                  aria-controls="auth-password"
                  @click="showPassword = !showPassword"
                >
                  {{ showPassword ? 'Hide' : 'Show' }}
                </Button>
              </div>
            </Field>

            <p v-if="error" class="text-sm font-bold text-destructive font-sans">
              {{ error }}
            </p>
          </div>

          <div class="shrink-0 px-6 pt-4 pb-6">
            <Button type="submit" variant="pill" size="lg" class="w-full px-5 font-sans" :loading="loading">
              {{ loading
                ? (isRegister ? 'Creating account…' : 'Signing in…')
                : (isRegister ? 'Create account' : 'Sign in') }}
            </Button>
          </div>
        </form>
      </div>
    </DialogContent>
  </Dialog>
</template>
