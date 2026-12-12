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

const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const { afterEach, beforeEach, describe, expect, it, jest } = require('@jest/globals')

const { getPackageConfig } = require('../../dist/_helpers')
const { Extractor } = require('../../dist/extractor')

describe('package manifest lookup', () => {
  let root
  let pkg
  beforeEach(() => {
    root = fs.mkdtempSync(join(tmpdir(), 'cdx-webpack-'))
    pkg = join(root, 'node_modules', 'example')
    fs.mkdirSync(join(pkg, 'src', 'a'), { recursive: true })
    fs.mkdirSync(join(pkg, 'src', 'b'))
  })

  afterEach(() => {
    jest.restoreAllMocks()
    fs.rmSync(root, { recursive: true, force: true })
  })

  it('reads the shared manifest only once for sibling directories', () => {
    const path = join(pkg, 'package.json')
    fs.writeFileSync(path, '{"name":"example","version":"1.0.0"}')
    const read = jest.spyOn(fs, 'readFileSync')
    const cache = new Map()
    const first = getPackageConfig(join(pkg, 'src', 'a'), cache)
    const second = getPackageConfig(join(pkg, 'src', 'b'), cache)
    expect(first.path).toBe(path)
    expect(second).toEqual(first)
    expect(read.mock.calls.filter(([file]) => file === path)).toHaveLength(1)
  })

  it('reuses a miss without crossing the node_modules boundary', () => {
    fs.writeFileSync(join(root, 'package.json'), '{"name":"root","version":"1.0.0"}')
    const exists = jest.spyOn(fs, 'existsSync')
    const cache = new Map()
    expect(getPackageConfig(join(pkg, 'src', 'a'), cache)).toBeUndefined()
    expect(getPackageConfig(join(pkg, 'src', 'b'), cache)).toBeUndefined()
    expect(exists.mock.calls.filter(([file]) => file === join(pkg, 'package.json'))).toHaveLength(1)
  })

  it('keeps a nearer package distinct from a cached parent', () => {
    fs.writeFileSync(join(pkg, 'package.json'), '{"name":"example","version":"1.0.0"}')
    fs.writeFileSync(join(pkg, 'src', 'package.json'), '{"type":"module"}')
    const child = join(pkg, 'src', 'b', 'package.json')
    fs.writeFileSync(child, '{"name":"child","version":"2.0.0"}')
    const cache = new Map()
    expect(getPackageConfig(join(pkg, 'src', 'a'), cache).path).toBe(join(pkg, 'package.json'))
    expect(getPackageConfig(join(pkg, 'src', 'b'), cache).path).toBe(child)
  })

  it('stops at a malformed manifest even if a parent has been cached', () => {
    fs.writeFileSync(join(pkg, 'package.json'), '{"name":"example","version":"1.0.0"}')
    fs.writeFileSync(join(pkg, 'src', 'package.json'), '{')
    const cache = new Map()
    expect(getPackageConfig(pkg, cache).path).toBe(join(pkg, 'package.json'))
    expect(getPackageConfig(join(pkg, 'src', 'a'), cache)).toBeUndefined()
    expect(getPackageConfig(join(pkg, 'src', 'b'), cache)).toBeUndefined()
  })

  it('rechecks missing and changed manifests on each extraction', () => {
    const extractor = new Extractor()
    const make = jest.spyOn(extractor, 'makeComponent').mockImplementation(pkg => ({ version: pkg.packageJson.version }))
    const modules = [{ context: pkg, dependencies: [] }, { context: join(pkg, 'src'), dependencies: [] }]
    const path = join(pkg, 'package.json')
    expect(extractor.generateComponents(modules, false).size).toBe(0)
    for (const version of ['1.0.0', '2.0.0']) {
      fs.writeFileSync(path, JSON.stringify({ name: 'example', version }))
      expect(extractor.generateComponents(modules, false).get(path).version).toBe(version)
    }
    expect(make).toHaveBeenCalledTimes(2)
  })
})
