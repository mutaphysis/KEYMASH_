//! MYCELIUM_'s GLSL, as the web compiles it, turned into WGSL for wgpu: the GLSL stays the one source while the
//! forest moves to Rust. `cargo run -p shaders` (from native/):
//!
//! 1. `bun shaders/dump.ts`: every program's stages, #includes and #defines in place (src/engine/shaders.ts).
//! 2. glslang: GLSL → SPIR-V. The varyings' locations pinned by name first (pin_locations). `#version 300 es` becomes 450; `-R` gathers the loose uniforms of a stage into one
//!    block (gl_DefaultUniformBlock), the bindings and locations are numbered automatically.
//! 3. spirv-opt `--split-combined-image-sampler`: a `sampler2D` becomes a texture and a sampler, as WebGPU has them
//!    (naga's SPIR-V reader takes no combined ones). Both keep the old binding.
//! 4. naga: SPIR-V → WGSL, with the bindings numbered again, by name across both stages of a program so they agree:
//!    the vertex stage's uniform block at 0, the fragment stage's at 1, then a texture and its sampler per name.
//! 5. Uniform arrays of scalars and vec2s padded as std140 lays them out, an element per 16 bytes: WGSL has no
//!    array stride, so `array<f32, 56>` would read them 4 apart (and wgpu refuses it in a uniform buffer). Each such
//!    element becomes a struct of 16 bytes, aligned to 16 as std140 aligns every array (`Std140_f32 { @align(16)
//!    @size(16) v: f32 }`), each read of one `[i].v`. The WGSL is then read back and validated, as wgpu will.
//! 6. A constant table indexed at run time (`const vec3 X[48]`) comes out of glslang as a function's array, filled
//!    for every pixel (`indexable`): kilobytes of private memory per thread that spill out of registers (the canopy
//!    took 300 ms a frame). Each becomes a module's `const`, which Metal keeps in constant memory (hoisted).
//! 7. The vertex stage's position times `FLIP_Y`, an override constant (1 unless the pipeline sets it): WebGL keeps a
//!    target's rows bottom-up, wgpu top-down, so what reads a target by screen position (post's uScene, the sky)
//!    would find it upside down. A pass into a target sets −1 and stores it as WebGL does (gl_FragCoord too); the
//!    pass onto the screen keeps 1.
//!
//! Writes `native/target/shaders/<program>.vert.wgsl`, `.frag.wgsl` and `<program>.json` (its blocks' members with
//! their offsets, its textures and samplers by name and binding): the renderer sets uniforms by name from it, as
//! src/engine/gl.ts does. Needs bun, glslang and spirv-opt (Homebrew: glslang, spirv-tools) on PATH.
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::process::Command;

use naga::{AddressSpace, ResourceBinding, TypeInner};
use serde::Serialize;

#[derive(Serialize, Default)]
struct Reflection {
    /// per stage ("vert", "frag") its uniform block, if it has one
    blocks: BTreeMap<String, Block>,
    /// texture name → binding (its sampler is binding + 1)
    textures: BTreeMap<String, Texture>,
}

#[derive(Serialize)]
struct Block {
    binding: u32,
    size: u32,
    members: Vec<Member>,
}

#[derive(Serialize)]
struct Member {
    name: String,
    offset: u32,
    /// the WGSL type, e.g. "vec3<f32>" or "array<vec4<f32>, 8>"
    ty: String,
    size: u32,
}

#[derive(Serialize)]
struct Texture {
    binding: u32,
    sampler: Option<u32>,
    /// "2d", "2d_array", …; whether it holds floats, ints or uints
    dim: String,
    kind: String,
}

fn run(cmd: &mut Command) -> Result<(), String> {
    let out = cmd.output().map_err(|e| format!("{cmd:?}: {e}"))?;
    if out.status.success() {
        return Ok(());
    }
    Err(format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr)))
}

/// the varyings' locations pinned by name: the vertex stage's outs numbered in order, the fragment stage's ins given
/// the same. glslang's --auto-map-locations numbers each stage on its own, by what it uses, so a fragment stage that
/// skips a varying would read the next one in its place (WebGL matches them by name)
fn pin_locations(src: &str, stage: &str, at: &mut HashMap<String, u32>) -> Result<String, String> {
    let decl = regex::Regex::new(r"(?m)^(\s*)((?:(?:flat|smooth|centroid|highp|mediump|lowp)\s+)*)(in|out)\s+(\w+)\s+(\w+)\s*(\[\s*(\d+)\s*\])?\s*;").unwrap();
    let want = if stage == "vert" { "out" } else { "in" };
    let mut next = 0;
    let mut err = None;
    let out = decl.replace_all(src, |c: &regex::Captures| {
        if &c[3] != want {
            return c[0].to_string();
        }
        let name = c[5].to_string();
        let loc = if stage == "vert" {
            let l = next;
            // a matrix takes a location per column, an array one per element
            let cols = c[4].strip_prefix("mat").and_then(|m| m[..1].parse::<u32>().ok()).unwrap_or(1);
            next += cols * c.get(7).map_or(1, |n| n.as_str().parse().unwrap_or(1));
            at.insert(name, l);
            l
        } else {
            match at.get(&name) {
                Some(&l) => l,
                None => {
                    err = Some(format!("{name}: read by the fragment stage, not written by the vertex stage"));
                    0
                }
            }
        };
        format!("{}layout(location = {loc}) {}{} {} {}{};", &c[1], &c[2], &c[3], &c[4], &c[5], c.get(6).map_or("", |m| m.as_str()))
    });
    err.map_or(Ok(out.into_owned()), Err)
}

/// one stage's GLSL file → split SPIR-V → a naga module
fn module(glsl: &Path, stage: &str, work: &Path, locations: &mut HashMap<String, u32>) -> Result<naga::Module, String> {
    let name = glsl.file_name().unwrap().to_string_lossy().to_string();
    let src = std::fs::read_to_string(glsl).map_err(|e| e.to_string())?;
    let src = pin_locations(&src, stage, locations)?;
    // 450 for Vulkan's rules; the `precision` lines stay, they mean nothing there
    let src = src.replacen("#version 300 es", "#version 450", 1);
    let g = work.join(format!("{name}.glsl"));
    std::fs::write(&g, src).map_err(|e| e.to_string())?;
    let spv = work.join(format!("{name}.spv"));
    let split = work.join(format!("{name}.split.spv"));
    run(Command::new("glslang").args(["-V", "-R", "--auto-map-bindings", "--auto-map-locations", "-S", stage]).arg(&g).arg("-o").arg(&spv))?;
    run(Command::new("spirv-opt").arg("--split-combined-image-sampler").arg(&spv).arg("-o").arg(&split))?;
    let bytes = std::fs::read(&split).map_err(|e| e.to_string())?;
    // WebGL's clip space (y up), not Vulkan's: naga would flip y for a SPIR-V written for Vulkan
    let options = naga::front::spv::Options { adjust_coordinate_space: false, ..Default::default() };
    naga::front::spv::parse_u8_slice(&bytes, &options).map_err(|e| format!("{e:?}"))
}

fn wgsl_type(m: &naga::Module, ty: naga::Handle<naga::Type>) -> String {
    use naga::common::wgsl::TypeContext;
    let gctx = m.to_ctx();
    gctx.type_to_string(ty)
}

/// renumbers a stage's resources (see the top) and records them. The split names a texture `<name>_image` and its
/// sampler `<name>_sampler`: both are recorded under `<name>`, the GLSL uniform's
fn rebind(m: &mut naga::Module, stage: &str, refl: &mut Reflection) {
    let handles: Vec<_> = m.global_variables.iter().map(|(h, _)| h).collect();
    let base = |n: &str, suffix: &str| n.strip_suffix(suffix).unwrap_or(n).to_string();
    // textures first, so a sampler finds its texture whichever comes first
    for pass in 0..2 {
        for &h in &handles {
            let (space, ty, name) = {
                let v = &m.global_variables[h];
                (v.space, v.ty, v.name.clone().unwrap_or_default())
            };
            let binding = match (pass, space, &m.types[ty].inner) {
                (0, AddressSpace::Uniform, TypeInner::Struct { members, span }) => {
                    let binding = if stage == "vert" { 0 } else { 1 };
                    let members = members
                        .iter()
                        .map(|s| Member {
                            name: s.name.clone().unwrap_or_default(),
                            offset: s.offset,
                            ty: wgsl_type(m, s.ty),
                            size: m.types[s.ty].inner.size(m.to_ctx()),
                        })
                        .collect();
                    refl.blocks.insert(stage.into(), Block { binding, size: *span, members });
                    binding
                }
                (0, AddressSpace::Handle, &TypeInner::Image { dim, arrayed, class }) => {
                    let next = 2 + 2 * refl.textures.len() as u32;
                    let t = refl.textures.entry(base(&name, "_image")).or_insert_with(|| Texture {
                        binding: next,
                        sampler: None,
                        dim: format!("{dim:?}{}", if arrayed { "Array" } else { "" }),
                        kind: match class {
                            naga::ImageClass::Sampled { kind, .. } => format!("{kind:?}"),
                            other => format!("{other:?}"),
                        },
                    });
                    t.binding
                }
                (1, AddressSpace::Handle, TypeInner::Sampler { .. }) => {
                    let Some(t) = refl.textures.get_mut(&base(&name, "_sampler")) else {
                        panic!("{stage}: sampler {name} has no texture");
                    };
                    t.sampler = Some(t.binding + 1);
                    t.binding + 1
                }
                _ => continue,
            };
            m.global_variables[h].binding = Some(ResourceBinding { group: 0, binding });
        }
    }
}

fn wgsl(m: &naga::Module) -> Result<String, String> {
    let info = naga::valid::Validator::new(naga::valid::ValidationFlags::all(), naga::valid::Capabilities::all())
        .validate(m)
        .map_err(|e| format!("{:?}", e.into_inner()))?;
    naga::back::wgsl::write_string(m, &info, naga::back::wgsl::WriterFlags::empty()).map_err(|e| e.to_string())
}

/// the uniform block's arrays of 4- and 8-byte elements as std140 pads them (step 5)
fn padded(wgsl: &str) -> Result<String, String> {
    let Some(start) = wgsl.find("struct gl_DefaultUniformBlock {") else { return Ok(wgsl.to_string()) };
    let end = start + wgsl[start..].find("\n}").ok_or("uniform block unclosed")?;
    let member = regex::Regex::new(r"(?m)^(\s+)(\w+): array<(f32|i32|u32|vec2<(?:f32|i32|u32)>), (\d+)>,$").unwrap();
    let mut out = wgsl.to_string();
    let mut wrappers = std::collections::BTreeSet::new();
    let block = &wgsl[start..end];
    for c in member.captures_iter(block) {
        let (name, ty, n) = (&c[2], &c[3], &c[4]);
        let wrapper = format!("Std140_{}", ty.replace(['<', '>'], "_").trim_end_matches('_'));
        wrappers.insert(format!("struct {wrapper} {{\n    @align(16) @size(16) v: {ty},\n}}\n"));
        // aligned on the member too: naga doesn't carry the element's alignment up to the array
        out = out.replacen(&c[0], &format!("{}@align(16) {name}: array<{wrapper}, {n}>,", &c[1]), 1);
        let read = regex::Regex::new(&format!(r"\.{name}\[([^\]]+)\]")).unwrap();
        out = read.replace_all(&out, format!(".{name}[$1].v")).into_owned();
        // every use of it must have been a read of one element
        let uses = out.matches(&format!(".{name}")).count();
        let reads = out.matches(&format!(".{name}[")).count();
        if uses != reads {
            return Err(format!("{name}: used whole, not only an element at a time"));
        }
    }
    let defs: String = wrappers.into_iter().collect();
    Ok(format!("{defs}{}{out}", if defs.is_empty() { "" } else { "\n" }))
}

/// the uniform block as the WGSL lays it out is where the reflection says (and the renderer writes) each member
fn same_layout(m: &naga::Module, block: Option<&Block>) -> Result<(), String> {
    let Some(block) = block else { return Ok(()) };
    for (_, g) in m.global_variables.iter() {
        if g.space != AddressSpace::Uniform {
            continue;
        }
        let TypeInner::Struct { members, .. } = &m.types[g.ty].inner else { continue };
        for want in &block.members {
            let got = members.iter().find(|x| x.name.as_deref() == Some(&want.name)).ok_or(format!("WGSL lost {}", want.name))?;
            if got.offset != want.offset {
                return Err(format!("WGSL puts {} at {}, std140 at {}", want.name, got.offset, want.offset));
            }
        }
    }
    Ok(())
}

/// the tables glslang copies into a function's arrays made the module's constants again (step 6). Only an array
/// assigned once, from literals alone, and otherwise only read by index
fn hoisted(wgsl: &str) -> Result<String, String> {
    let assign = regex::Regex::new(r"(?m)^\s*(indexable\w*) = (array<.+?, \d+>)\(([^;]*)\);\n").unwrap();
    let mut out = wgsl.to_string();
    let mut tables: Vec<(String, String)> = vec![];
    for c in assign.captures_iter(wgsl) {
        let (var, ty, init) = (&c[1], &c[2], &c[3]);
        // literals only: no value of the shader's own
        if init.contains("_e") || init.contains("unnamed") {
            continue;
        }
        let assigns = regex::Regex::new(&format!(r"\b{var} =")).unwrap().find_iter(wgsl).count();
        let uses = regex::Regex::new(&format!(r"\b{var}\b")).unwrap().find_iter(wgsl).count();
        let reads = regex::Regex::new(&format!(r"\b{var}\[")).unwrap().find_iter(wgsl).count();
        // its declaration, the one assignment, the reads
        if assigns != 1 || uses != reads + 2 {
            continue;
        }
        let value = format!("{ty}({init})");
        let name = match tables.iter().position(|(_, v)| *v == value) {
            Some(i) => format!("TABLE_{i}"),
            None => {
                tables.push((ty.to_string(), value));
                format!("TABLE_{}", tables.len() - 1)
            }
        };
        out = out.replacen(&c[0], "", 1);
        let decl = regex::Regex::new(&format!(r"(?m)^\s*var {var}: array<.+?, \d+>;\n")).unwrap();
        out = decl.replace(&out, "").into_owned();
        out = regex::Regex::new(&format!(r"\b{var}\[")).unwrap().replace_all(&out, format!("{name}[")).into_owned();
    }
    let consts: String = tables.iter().enumerate().map(|(i, (ty, v))| format!("const TABLE_{i}: {ty} = {v};\n")).collect();
    Ok(format!("{consts}{out}"))
}

/// the vertex stage's position, as its entry point hands it on, times FLIP_Y (step 7)
fn flippable(wgsl: &str) -> Result<String, String> {
    let entry = wgsl.find("@vertex").ok_or("no @vertex entry point")?;
    let (head, tail) = wgsl.split_at(entry);
    let found: Vec<_> = tail.match_indices(".gl_Position;").collect();
    let [(at, m)] = found.as_slice() else { return Err(format!("{} positions handed on, not 1", found.len())) };
    let tail = format!("{}.gl_Position * vec4<f32>(1f, FLIP_Y, 1f, 1f);{}", &tail[..*at], &tail[at + m.len()..]);
    Ok(format!("override FLIP_Y: f32 = 1f;\n\n{head}{tail}"))
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    let out = root.join("target/shaders");
    let glsl = out.join("glsl");
    let work = out.join("spv");
    for d in [&glsl, &work] {
        std::fs::create_dir_all(d).unwrap();
    }
    if let Err(e) = run(Command::new("bun").arg(root.join("shaders/dump.ts")).arg(&glsl)) {
        eprintln!("dump: {e}");
        std::process::exit(1);
    }
    let only: Vec<String> = std::env::args().skip(1).collect();
    let mut names: Vec<String> = std::fs::read_dir(&glsl)
        .unwrap()
        .filter_map(|e| e.ok()?.file_name().to_str()?.strip_suffix(".vert").map(String::from))
        .filter(|n| only.is_empty() || only.contains(n))
        .collect();
    names.sort();
    let (mut ok, mut failed) = (0, Vec::new());
    for name in &names {
        let mut refl = Reflection::default();
        let mut result = Ok(());
        let mut locations = HashMap::new();
        for stage in ["vert", "frag"] {
            let r = module(&glsl.join(format!("{name}.{stage}")), stage, &work, &mut locations).and_then(|mut m| {
                rebind(&mut m, stage, &mut refl);
                let src = hoisted(&padded(&wgsl(&m)?)?)?;
                let src = if stage == "vert" { flippable(&src)? } else { src };
                // as wgpu will read it: WGSL keeps no array strides, so a layout the IR held may not survive the trip
                let back = naga::front::wgsl::parse_str(&src).map_err(|e| format!("WGSL: {}", e.emit_to_string(&src)))?;
                naga::valid::Validator::new(naga::valid::ValidationFlags::all(), naga::valid::Capabilities::all())
                    .validate(&back)
                    .map_err(|e| format!("WGSL: {:?}", e.into_inner()))?;
                same_layout(&back, refl.blocks.get(stage))?;
                std::fs::write(out.join(format!("{name}.{stage}.wgsl")), src).map_err(|e| e.to_string())
            });
            if let Err(e) = r {
                result = Err(format!("{stage}: {e}"));
                break;
            }
        }
        match result {
            Ok(()) => {
                std::fs::write(out.join(format!("{name}.json")), serde_json::to_string_pretty(&refl).unwrap()).unwrap();
                ok += 1;
            }
            Err(e) => failed.push(format!("{name}: {}", e.lines().take(6).collect::<Vec<_>>().join("\n    "))),
        }
    }
    for f in &failed {
        eprintln!("{f}");
    }
    println!("{ok} / {} programs → {}", names.len(), out.display());
    if !failed.is_empty() {
        std::process::exit(1);
    }
}
