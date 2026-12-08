<#
.SYNOPSIS
    Starts the BFF and the storefront, against a Norce tenant or the mock data.

.DESCRIPTION
    - Installs npm packages in bff/ and productpage-vue/ when node_modules is missing
    - Warns when bff\.env is missing
    - Starts the BFF (http://localhost:3000) and the frontend (http://localhost:5173)

    The arguments are set as environment variables before the processes start.
    Neither dotenv nor Vite's loadEnv overrides a variable that is already in the
    environment, so what is passed here wins over the .env files without touching
    them.

    Passing an application or a host also selects live mode, because asking for a
    specific tenant and being served the fixtures is never what was meant.

    Show this help with .\run.ps1 -h, or Get-Help .\run.ps1 -Full.

.EXAMPLE
    .\run.ps1
    Whatever bff\.env says.

.EXAMPLE
    .\run.ps1 -Mock
    The /mockdata fixtures, whatever bff\.env says.

.EXAMPLE
    .\run.ps1 -a 1042 -c 5
    Norce Open Demo, on the API host bff\.env names.

.EXAMPLE
    .\run.ps1 -a 1234 -c 7
    Another application on that same host, without naming its slug. Good for
    looking around; see -Slug for what it leaves out.

.EXAMPLE
    .\run.ps1 -a 1234 -c 7 -s acme
    Application 1234 by its own slug, acme, on playground.

.EXAMPLE
    .\run.ps1 -a 1234 -c 7 -s acme -e prod
    The same in production.

.EXAMPLE
    .\run.ps1 1234 7 acme prod
    The same without the switch names. The order is fixed - application,
    category, slug, environment - and nothing can be skipped: in
    .\run.ps1 1234 7 prod, "prod" is taken as the slug.
#>

param(
    # Skip npm ci / npm install, even when node_modules is missing.
    [switch]$SkipInstall,

    # Serve the /mockdata fixtures whatever bff\.env says. Cannot be combined
    # with -a, -s or -e: those name a tenant, and mock mode reads none.
    [switch]$Mock,

    # Norce application id, sent with every call: it selects the application.
    # With -c it is enough to start a working site for any application your
    # credentials reach. The hosts are then not the client's own: see -Slug.
    [Alias('a')]
    [int]$ApplicationId,

    # Root category that the product list and the filters are scoped to.
    [Alias('c')]
    [int]$CategorySeed,

    # Your slug: the first part of the API host name and of the media CDN host
    # name. It has no default. Always use your own: Norce traces calls by it,
    # and a slug that is not yours can be turned off. The media host answers
    # for one client only, so there the slug has to be that client's.
    #
    # -a without -s is a shortcut for looking at one client after another
    # without looking up each slug. The API calls keep the host in bff\.env,
    # and the image host is worked out from the application - see
    # Get-SharedMediaHost. It is not how a storefront is configured.
    [Alias('s')]
    [string]$Slug,

    # Which environment to reach, playground when -s is given without it.
    # Production has no environment segment in the host name, which is why
    # this is a set rather than free text. Needs -s: the environment is one
    # part of a host name, and the slug is the other.
    [Alias('e')]
    [ValidateSet('playground', 'stage', 'prod')]
    [string]$Environment,

    # Show this help and exit. -? does the same without the parameter list.
    [Alias('h')]
    [switch]$Help
)

if ($Help) {
    Get-Help $PSCommandPath -Detailed
    return
}

# No arguments is a real run, not a request for help - it is how a fresh clone
# starts on the fixtures - so only point at the options.
if ($PSBoundParameters.Count -eq 0) {
    Write-Host "Tip: .\run.ps1 -h lists the options." -ForegroundColor DarkGray
}

$ErrorActionPreference = "Stop"

# Everything this script sets has to reach the BFF and Vite, which inherit the
# environment when they are started - but `$env:` belongs to the PowerShell
# process, not to the script, so those values would outlive the run and leak
# into the next one in the same terminal. That matters most for the person who
# follows the setup banner: a zero-config run would leave MOCK_DATA=true behind,
# and the next run, with a freshly written live bff\.env, would still serve the
# fixtures - dotenv does not override an inherited variable. A tenant chosen
# with -a would stick the same way.
#
# So record the previous value the first time each name is set, and put it back
# once both processes have started. They inherit at spawn time, so restoring
# afterwards takes nothing away from them.
$launcherEnv = @{}

function Set-LauncherEnv {
    param([string]$name, [string]$value)

    if (-not $launcherEnv.ContainsKey($name)) {
        $launcherEnv[$name] = [Environment]::GetEnvironmentVariable($name)
    }
    Set-Item -Path "env:$name" -Value $value
}

function Restore-LauncherEnv {
    foreach ($name in @($launcherEnv.Keys)) {
        $previous = $launcherEnv[$name]
        if ($null -eq $previous) {
            Remove-Item -Path "env:$name" -ErrorAction SilentlyContinue
        } else {
            Set-Item -Path "env:$name" -Value $previous
        }
    }
    $launcherEnv.Clear()
}

function Assert-Tool {
    param([string]$name, [string]$versionArg = "--version")
    try {
        $null = & $name $versionArg
    } catch {
        Write-Error "Could not find '$name' in PATH. Install it first."
    }
}

function Ensure-NpmDeps {
    param([string]$projPath)

    if (-not (Test-Path (Join-Path $projPath "package.json"))) {
        Write-Warning "Skipping '$projPath' (no package.json)."
        return
    }

    if ($SkipInstall) {
        Write-Host "⏭  Skipping npm install in '$projPath' (-SkipInstall)."
        return
    }

    $nodeModules = Join-Path $projPath "node_modules"
    $lockFile    = Join-Path $projPath "package-lock.json"

    Push-Location $projPath
    try {
        if (-not (Test-Path $nodeModules)) {
            if (Test-Path $lockFile) {
                Write-Host "📦 Running 'npm ci' in $projPath ..."
                npm ci
            } else {
                Write-Host "📦 Running 'npm install' in $projPath ..."
                npm install
            }
        } else {
            Write-Host "✅ npm packages already installed in $projPath"
        }
    } finally {
        Pop-Location
    }
}

# The image host for -a without -s. A shortcut for whoever starts this repo
# against one client after another, and not something a storefront does: a
# storefront knows its own slug and configures its slug host, as
# productpage-vue\.env.example says.
#
# An application id does not give a slug, but it does give the client's id,
# and Norce also serves a client's media on a shared host under that id:
# https://media.<environment>.cdn-norce.tech/<clientId>/<fileKey>. So the BFF
# is asked which client owns the application, through its own
# /api/application, and the environment is read from the API host the BFF
# calls. Returns nothing when either cannot be found.
function Get-SharedMediaHost {
    # API_BASE as the BFF reads it: the environment wins over bff\.env.
    $apiBase = $env:API_BASE
    if (-not $apiBase -and $envContent -match '(?m)^\s*API_BASE\s*=\s*"?([^"\s#]+)') { $apiBase = $Matches[1] }

    # <slug>.api-<region>.<environment>.norce.tech, no environment in production.
    if ($apiBase -notmatch '^https://[^./]+\.api-[a-z]+(\.[a-z0-9-]+)?\.norce\.tech') { return $null }
    $environmentPart = $Matches[1]

    # The BFF needs a moment to start, and a token and GetApplication take
    # another. An answer with an error status means it is up and the call
    # failed, so waiting longer changes nothing.
    $clientId = $null
    $giveUpAt = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $giveUpAt -and -not $bffProc.HasExited) {
        try {
            $clientId = (Invoke-RestMethod -Uri 'http://localhost:3000/api/application' -TimeoutSec 10).ClientId
            break
        } catch {
            if ($_.Exception.Response) { break }
            Start-Sleep -Seconds 1
        }
    }

    if (-not $clientId) { return $null }
    return "https://media$environmentPart.cdn-norce.tech/$clientId"
}

function Start-NpmApp {
    param(
        [string]$projPath,
        [string]$scriptName
    )

    if (-not (Test-Path (Join-Path $projPath "package.json"))) {
        Write-Warning "Skipping start in '$projPath' (no package.json)."
        return $null
    }

    Write-Host "🚀 Starting '$scriptName' in $projPath ..."
    $cmd = "cd `"$projPath`" && npm run $scriptName"
    $p = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", $cmd `
       -NoNewWindow -PassThru
    return $p
}


# --- Prerequisites ----------------------------------------------------
Assert-Tool -name "node" -versionArg "--version"
Assert-Tool -name "npm"  -versionArg "--version"

# The same Node.js version check that `npm install` runs in the repository root.
node (Join-Path $PSScriptRoot "scripts/check-node.js")
if ($LASTEXITCODE -ne 0) { exit 1 }

$root = $PSScriptRoot
$bffPath = Join-Path $root "bff"
$fePath  = Join-Path $root "productpage-vue"

# --- .env check for the BFF -------------------------------------------
$envFile = Join-Path $bffPath ".env"
$envExample = Join-Path $bffPath ".env.example"
$namesATarget = $ApplicationId -or $Slug -or $Environment

# -Mock and a named tenant contradict each other. Picking one silently would
# show either the fixtures or a live tenant to someone who asked for the other.
if ($Mock -and $namesATarget) {
    Write-Error "-Mock cannot be combined with -a, -s or -e: mock mode serves the /mockdata fixtures and reads no tenant."
}

# The hosts are <slug>.api-se.<environment>.norce.tech and
# <slug>.<environment>.cdn-norce.tech, and there is no slug to fall back on:
# a built-in one would send every tenant's calls through a slug that is not
# theirs.
if ($Environment -and -not $Slug) {
    Write-Error "-e needs -s: the environment is one part of the host name and your slug is the other. Example: .\run.ps1 -s <your-slug> -e $Environment"
}

# The /mockdata fixtures are a capture of Norce Open Demo on playground, so
# their images are on that client's media host. The frontend has no default for
# it, so the script sets it whenever it is the one choosing the fixtures. The
# same goes for the flag group the fixtures' badges are in: flag groups are
# client data, and the BFF has no default for BADGE_FLAG_GROUPS.
$fixtureMediaHost = 'https://norce-open-demo.playground.cdn-norce.tech'
$fixtureBadgeGroups = '1'

if (-not (Test-Path $envFile)) {
    # The BFF only ever enters mock mode when MOCK_DATA=true, so a fresh clone
    # with no .env would otherwise exit at the configuration check. Asking for
    # the fixtures on its behalf keeps `git clone` + `.\run.ps1` working, and
    # saying so out loud keeps mock mode something that was chosen rather than
    # something that happened. Naming a tenant means the opposite was meant, so
    # that case is left to fail with the BFF's own message.
    if (-not $namesATarget) {
        Set-LauncherEnv 'MOCK_DATA' 'true'
        Set-LauncherEnv 'VITE_MEDIA_CDN_HOST' $fixtureMediaHost
        Set-LauncherEnv 'BADGE_FLAG_GROUPS' $fixtureBadgeGroups
    }

    Write-Host ""
    Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Yellow
    if ($namesATarget) {
        Write-Host "  'bff\.env' is missing, and a tenant was named on the command line." -ForegroundColor Yellow
        Write-Host "  The BFF needs API_BASE, OAUTH_ID and OAUTH_SECRET to reach it," -ForegroundColor Yellow
        Write-Host "  and will say so and stop." -ForegroundColor Yellow
    } else {
        Write-Host "  'bff\.env' is missing, so MOCK_DATA=true was set for this run." -ForegroundColor Yellow
        Write-Host "  Product data comes from the local JSON files in /mockdata," -ForegroundColor Yellow
        Write-Host "  which are a capture of Norce Open Demo." -ForegroundColor Yellow
    }
    Write-Host "" -ForegroundColor Yellow
    Write-Host "  To use the real Norce APIs:" -ForegroundColor Yellow
    Write-Host "    1. Copy the example file:  cp bff\.env.example bff\.env" -ForegroundColor White
    Write-Host "    2. Fill in your Norce OAuth credentials (OAUTH_ID, OAUTH_SECRET)" -ForegroundColor White
    Write-Host "    3. Set MOCK_DATA=false" -ForegroundColor White
    Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Yellow
    Write-Host ""
} else {
    # .env exists — check whether MOCK_DATA=true
    $envContent = Get-Content $envFile -Raw
    if ($envContent -match '(?m)^\s*MOCK_DATA\s*=\s*true') {
        Write-Host ""
        Write-Host "ℹ  MOCK_DATA=true in bff\.env — the BFF starts in mock mode." -ForegroundColor Cyan
        Write-Host "   Set MOCK_DATA=false to use the real Norce APIs." -ForegroundColor Cyan
        Write-Host ""
    }
}

# --- Command-line overrides -------------------------------------------
if ($ApplicationId) { Set-LauncherEnv 'APPLICATION_ID' "$ApplicationId" }
if ($CategorySeed)  { Set-LauncherEnv 'CATEGORY_SEED'  "$CategorySeed" }

# Flag groups are the client's own, so the badge groups bff\.env names are its
# application's: in another application the same ids are other groups, which
# can hold internal flags. -a with another application than bff\.env's shows no
# badges for that run, whether the groups come from bff\.env or the terminal.
# The value is one space, not empty: Windows PowerShell 5.1 removes a variable
# set to an empty string, and dotenv would then fill in bff\.env's. The BFF
# reads the space as no groups. The groups are not read here: whatever they
# are, they are not this application's, and the space is harmless when there
# were none. Reading them would have to match the BFF's parsing exactly, and a
# quoted value starting with a space slipped through the pattern that did.
# dotenv takes APPLICATION_ID bare, in double quotes or in single quotes, and so
# does the pattern below.
$envApplicationId = if ($envContent -match '(?m)^\s*APPLICATION_ID\s*=\s*["'']?(\d+)') { $Matches[1] }
$badgesCleared = $ApplicationId -and "$ApplicationId" -ne $envApplicationId
if ($badgesCleared) { Set-LauncherEnv 'BADGE_FLAG_GROUPS' ' ' }

# -Slug and -Environment compose the hosts. Production has no environment
# segment: <slug>.api-se.norce.tech rather than <slug>.api-se.<env>.norce.tech.
$apiHost = $null
if ($Slug) {
    $hostEnv = if ($Environment) { $Environment } else { 'playground' }

    $apiHost = if ($hostEnv -eq 'prod') {
        "https://$Slug.api-se.norce.tech"
    } else {
        "https://$Slug.api-se.$hostEnv.norce.tech"
    }

    Set-LauncherEnv 'API_BASE' $apiHost

    # Norce Checkout has its own base URL but lives on the same host. Moving one
    # without the other puts Commerce and Checkout in different environments,
    # which fails deep inside the order flow instead of at startup. The
    # storefront branch has no checkout code and ignores this variable.
    Set-LauncherEnv 'NCO_BASE' $apiHost

    # Images come from a third host, named by the same slug, which Vite reads
    # on its own. Leaving it behind gives working API calls and 404 on every
    # product image - the kind of half-switched state that looks like a data
    # problem.
    $mediaHost = if ($hostEnv -eq 'prod') {
        "https://$Slug.cdn-norce.tech"
    } else {
        "https://$Slug.$hostEnv.cdn-norce.tech"
    }
    Set-LauncherEnv 'VITE_MEDIA_CDN_HOST' $mediaHost

    # The identity scope follows the environment. Stage is mid-rename from `lab`
    # to `stage` in Norce, so that one is left to bff\.env rather than guessed.
    if ($hostEnv -eq 'playground') { Set-LauncherEnv 'OAUTH_SCOPE' 'playground' }
    if ($hostEnv -eq 'prod')       { Set-LauncherEnv 'OAUTH_SCOPE' 'prod' }
}

# Asking for a tenant or a host means asking for live data. The BFF cannot make
# this call itself: by the time index.js reads process.env, a value from the
# command line and one from bff\.env look identical, so the precedence has to be
# applied here, where the command line is still visible.
if ($namesATarget) { Set-LauncherEnv 'MOCK_DATA' 'false' }

# -Mock wins over bff\.env the same way, and for the same reason it has to be
# done here. The image host is pinned to the fixtures' own - another client's
# host left in productpage-vue\.env would give the fixtures a 404 on every
# image.
if ($Mock) {
    Set-LauncherEnv 'MOCK_DATA' 'true'
    Set-LauncherEnv 'VITE_MEDIA_CDN_HOST' $fixtureMediaHost
    Set-LauncherEnv 'BADGE_FLAG_GROUPS' $fixtureBadgeGroups
    Write-Host ""
    Write-Host "-Mock: the BFF serves the /mockdata fixtures (Norce Open Demo), whatever bff\.env says." -ForegroundColor Cyan
    Write-Host ""
}

if ($ApplicationId -or $CategorySeed -or $apiHost) {
    Write-Host ""
    Write-Host "Overridden from the command line:" -ForegroundColor Cyan
    if ($ApplicationId) { Write-Host "   APPLICATION_ID       = $ApplicationId" -ForegroundColor Cyan }
    if ($CategorySeed)  { Write-Host "   CATEGORY_SEED        = $CategorySeed"  -ForegroundColor Cyan }
    if ($apiHost)       { Write-Host "   API_BASE             = $apiHost"       -ForegroundColor Cyan }
    if ($apiHost)       { Write-Host "   NCO_BASE             = $apiHost"       -ForegroundColor Cyan }
    if ($mediaHost)     { Write-Host "   VITE_MEDIA_CDN_HOST  = $mediaHost"     -ForegroundColor Cyan }
    if ($badgesCleared) { Write-Host "   BADGE_FLAG_GROUPS    = none (any groups in bff\.env or the terminal belong to another application)" -ForegroundColor Cyan }
    # Only when a tenant or host was actually named: -c alone changes the slice
    # of the catalogue, not which tenant, and must not claim otherwise.
    if ($namesATarget)  { Write-Host "   MOCK_DATA            = false (a tenant was named)" -ForegroundColor Cyan }
    Write-Host ""

    if ($Environment -eq 'stage') {
        Write-Host "OAUTH_SCOPE is left as bff\.env has it - Norce is renaming the stage scope" -ForegroundColor Yellow
        Write-Host "from 'lab' to 'stage', so check which one your credentials expect." -ForegroundColor Yellow
        Write-Host ""
    }

    if ($Environment -eq 'prod') {
        Write-Host "Production. Reads are reads, but the checkout flow on the main branch writes:" -ForegroundColor Yellow
        Write-Host "it creates baskets and initiates NCO orders in whatever tenant it is pointed at." -ForegroundColor Yellow
        Write-Host ""
    }

    # -a moves Commerce to another tenant, but the NCO merchant, channel and
    # payment and delivery methods in bff\.env stay behind: they belong to one
    # tenant and cannot be derived from the application id. Clearing them here
    # would hide checkout config someone set on purpose, so say it instead -
    # only when -a really names another application than bff\.env does, and
    # only for the values that are actually set. The storefront branch has no
    # checkout code and never reads them.
    if ($ApplicationId -and "$ApplicationId" -ne $envApplicationId) {
        $staleNco = @('NCO_MERCHANT', 'NCO_CHANNEL', 'NCO_PAYMENT_METHOD_ID', 'NCO_DELIVERY_METHOD_ID') |
            Where-Object { $envContent -match "(?m)^\s*$_\s*=\s*`"?[^`"\s#]" }
        if ($staleNco) {
            Write-Host "Checkout still points at bff\.env's tenant$(if ($envApplicationId) { " (application $envApplicationId)" }):" -ForegroundColor Yellow
            Write-Host "   $($staleNco -join ', ') are set there, and -a does not move them." -ForegroundColor Yellow
            Write-Host "   Browsing is fine; do not run checkout against application $ApplicationId." -ForegroundColor Yellow
            Write-Host ""
        }
    }
}

# --- Install dependencies and start both apps -------------------------
# In `finally`, because a failed npm install or a failed start would otherwise
# leave the overrides in the terminal - the same leak as before, reached through
# the error path instead of the happy one. $ErrorActionPreference is Stop, so
# this is not hypothetical.
#
# "dev" rather than "start": node --watch reloads the BFF when index.js or
# mockBasket.js changes, so editing the backend does not mean restarting by
# hand. Note that a reload resets the in-memory mock basket.
try {
    Ensure-NpmDeps -projPath $bffPath
    Ensure-NpmDeps -projPath $fePath

    $bffProc = Start-NpmApp -projPath $bffPath -scriptName "dev"

    # -a without -s. The BFF is up first, because it is the one to ask.
    if ($ApplicationId -and -not $Slug) {
        Write-Host "Asking the BFF which client owns application $ApplicationId ..."
        $sharedMediaHost = Get-SharedMediaHost
        Write-Host ""
        if ($sharedMediaHost) {
            Set-LauncherEnv 'VITE_MEDIA_CDN_HOST' $sharedMediaHost
            Write-Host "No -s, so for this run:" -ForegroundColor Cyan
            Write-Host "   VITE_MEDIA_CDN_HOST  = $sharedMediaHost" -ForegroundColor Cyan
            Write-Host "   the shared media host with the client's id, and API calls keep the host in bff\.env." -ForegroundColor Cyan
            Write-Host "   That is this script's shortcut. A storefront uses its own slug in both: -s <slug>." -ForegroundColor Cyan
        } else {
            Write-Host "Could not work out the image host for application $ApplicationId." -ForegroundColor Yellow
            Write-Host "   Images come from VITE_MEDIA_CDN_HOST in productpage-vue\.env, which may name another client." -ForegroundColor Yellow
            Write-Host "   Name the client's slug to set both hosts: -s <slug>." -ForegroundColor Yellow
        }
        Write-Host ""
    }

    $feProc  = Start-NpmApp -projPath $fePath  -scriptName "dev"
} finally {
    # Both processes inherited what they need at spawn time, so taking the
    # values back out of this terminal costs them nothing.
    Restore-LauncherEnv
}

# --- Open the frontend in the browser ---------------------------------
try {
    Start-Sleep -Seconds 2
    Start-Process "http://localhost:5173"
} catch { }

Write-Host ""
Write-Host "✅ BFF:      http://localhost:3000" -ForegroundColor Green
Write-Host "✅ Frontend: http://localhost:5173" -ForegroundColor Green
Write-Host ""
Write-Host "Press Ctrl+C to stop."

# Keep the script alive while the processes run
if ($bffProc -or $feProc) {
    try {
        while ($true) {
            Start-Sleep -Seconds 1
            if ($bffProc -and $bffProc.HasExited) { $bffProc = $null; Write-Warning "The BFF process exited." }
            if ($feProc  -and $feProc.HasExited)  { $feProc  = $null; Write-Warning "The frontend process exited." }
            if (-not $bffProc -and -not $feProc) { break }
        }
    } finally {
        Write-Host "`nShutting down..." -ForegroundColor Yellow
        foreach ($proc in @($bffProc, $feProc)) {
            if ($proc -and -not $proc.HasExited) {
                try {
                    # taskkill /T kills the entire process tree (cmd + node children)
                    taskkill /T /F /PID $proc.Id 2>$null | Out-Null
                } catch { }
            }
        }
        # Reset console mode so the terminal works normally again
        [Console]::TreatControlCAsInput = $false
        Write-Host "Done." -ForegroundColor Green
    }
} else {
    Write-Warning "No processes were started. Check the output above."
}
