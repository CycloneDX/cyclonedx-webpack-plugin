/*!
This file is part of CycloneDX Webpack plugin.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.

SPDX-License-Identifier: Apache-2.0
Copyright (c) OWASP Foundation. All Rights Reserved.
*/

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import normalizePackageData from 'normalize-package-data'


export function isNonNullable<T>(value: T): value is NonNullable<T> {
  // NonNullable: not null and not undefined
  return value !== null && value !== undefined
}

export interface ValidPackageJSON {
  name: string
  version: string
}

export interface PackageDescription<PJ = any> {
  path: string
  packageJson: NonNullable<PJ>
}


const PACKAGE_MANIFEST_FILENAME = 'package.json'

export type PackageConfigCache = Map<string, PackageDescription<ValidPackageJSON> | undefined>

export function getPackageConfig(path: string, cache?: PackageConfigCache): PackageDescription<ValidPackageJSON> | undefined {
  const isSubDirOfNodeModules = isSubDirectoryOfNodeModulesFolder(path)
  const visited: string[] = []
  let result: PackageDescription<ValidPackageJSON> | undefined = undefined

  while (isAbsolute(path)) {
    // A cached undefined means the search already stopped without a usable manifest.
    if (cache?.has(path) === true) {
      result = cache.get(path)
      break
    }
    visited.push(path)
    const pathToPackageJson = join(path, PACKAGE_MANIFEST_FILENAME)
    if (existsSync(pathToPackageJson)) {
      try {
        /* eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expected */
        const contentOfPackageJson: NonNullable<any> = loadJsonFile(pathToPackageJson) ?? {}
        // only look for valid candidate if we are in a node_modules subdirectory
        if (!isSubDirOfNodeModules || isValidPackageJSON(contentOfPackageJson)) {
          result = {
            path: pathToPackageJson,
            /* eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expected */
            packageJson: contentOfPackageJson
          }
          break
        }
      } catch {
        break
      }
    }

    const nextPath = dirname(path)
    if (nextPath === path || isNodeModulesFolder(nextPath)) {
      break
    }
    path = nextPath /* eslint-disable-line  no-param-reassign -- ack */
  }
  if (cache !== undefined) {
    for (const dir of visited) {
      cache.set(dir, result)
    }
  }
  return result
}

const NODE_MODULES_FOLDERNAME = 'node_modules'

function isNodeModulesFolder(path: string): boolean {
  return path.endsWith(`${sep}${NODE_MODULES_FOLDERNAME}`)
}

function isSubDirectoryOfNodeModulesFolder(path: string): boolean {
  return path.includes(`${sep}${NODE_MODULES_FOLDERNAME}${sep}`)
}

export function isValidPackageJSON(pkg: any): pkg is ValidPackageJSON {
  // checking for the existence of name and version properties
  // both are required for a valid package.json according to https://docs.npmjs.com/cli/v10/configuring-npm/package-json
  return isNonNullable(pkg)
    /* eslint-disable @typescript-eslint/no-unsafe-member-access -- false-positive */
    && typeof pkg.name === 'string'
    && typeof pkg.version === 'string'
    /* eslint-enable @typescript-eslint/no-unsafe-member-access */
}

export function loadJsonFile(path: string): any {
  return JSON.parse(readFileSync(path, 'utf8'))
  // may be replaced by `require(f, { with: { type: "json" } })`
  // as soon as this spec is properly implemented.
  // see https://github.com/tc39/proposal-import-attributes
}

// region polyfills

/** Polyfill for Iterator.some() */
export function iterableSome<T>(i: Iterable<T>, t: (v: T) => boolean): boolean {
  for (const v of i) {
    if (t(v)) {
      return true
    }
  }
  return false
}

// endregion polyfills


export function isString (v: any): v is string {
  return typeof v === 'string'
}

export function normalizePackageManifest (data: any, warn?: normalizePackageData.WarnFn): asserts data is normalizePackageData.Package {
  /* eslint-disable-next-line @typescript-eslint/no-unsafe-assignment,@typescript-eslint/no-unsafe-member-access -- ack*/
  const oVersion = data.version

  /* eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- ack */
  normalizePackageData(data as normalizePackageData.Input, warn)

  if (isString(oVersion)) {
    // normalizer might have stripped version or sanitized it to SemVer -- we want the original
    /* eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, no-param-reassign -- ack */
    data.version = oVersion.trim()
  }
}

function sha256hex(data: string): string  {
  return createHash('sha256').update(data).digest('hex')
}

const spawRequiresShell = process.platform === "win32"

// region relative paths

// TODO use `yarn config get virtualFolder` result
const YarnBerryVirtualCacheRE = /^.*[/\\]__virtual__[/\\][^/\\]+[/\\]\d[/\\]\.yarn[/\\]berry[/\\]cache[/\\]/

const _YarnCacheFolders = new Map<string, string | null | undefined>()
function getYarnCacheFolder(cwd: string): string | null {
  let cf = _YarnCacheFolders.get(cwd)
  if (undefined === cf) {
    cf = ''
    // yarn 2+
    const sr2 = spawnSync('yarn', ['config', 'get', 'cacheFolder'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf-8',
      cwd,
      shell: spawRequiresShell,
    })
    if (sr2.status === 0) {
      cf = sr2.stdout.trim()
    } else {
      // yarn 1
      const sr1 = spawnSync('yarn', ['cache', 'dir'], {
          stdio: ['ignore', 'pipe', 'ignore'],
          encoding: 'utf-8',
          cwd,
          shell: spawRequiresShell,
        })
      if (sr1.status === 0) {
        cf = sr1.stdout.trim()
      }
    }
    cf = cf.length > 0
      ? `${resolve(cf)}${sep}`
      : null
    _YarnCacheFolders.set(cwd, cf)
  }
  return cf
}

const _BunCacheFolders = new Map<string, string | null | undefined>()
function getBunCacheFolder(cwd: string): string | null {
  let cf = _BunCacheFolders.get(cwd)
  if (undefined === cf) {
    cf = ''
    const sr = spawnSync('bun', ['pm', 'cache'], {
        stdio: ['ignore', 'pipe', 'ignore'],
        encoding: 'utf-8',
        cwd,
        shell: spawRequiresShell,
      })
    if (sr.status === 0) {
      cf = sr.stdout.trim()
    }
    cf = cf.length > 0
      ? `${resolve(cf)}${sep}`
      : null
    _BunCacheFolders.set(cwd, cf)
  }
  return cf
}

function mkRelativePath(absRoot: string, absPath: string): string {
  const ybvcf = YarnBerryVirtualCacheRE.exec(absPath)?.[0]
  if (ybvcf !== undefined) {
    return `yarnVBCache:${absPath.slice(ybvcf.length)}`
  }

  const ycf = getYarnCacheFolder(absRoot)
  if (ycf !== null && absPath.startsWith(ycf)) {
    return `yarnCache:${absPath.slice(ycf.length)}`
  }

  const bcf = getBunCacheFolder(absRoot)
  if (bcf !== null && absPath.startsWith(bcf)) {
    return `bunCache:${absPath.slice(bcf.length)}`
  }

  return relative(absRoot, absPath)
}

export function mkRelativePathReproducibleHash(absRoot: string, absPath: string): string {
  return sha256hex(mkRelativePath(absRoot, absPath).replaceAll(sep, '/'))
}

// endregion relative paths
