#!/usr/bin/env python3
"""Reusable Stylized-PBR material, image-packing, and UV helpers for Blender 5.3.

Every generated formal asset uses real Principled BSDF PBR materials backed by
textures in ``blender/textures/final/`` (CC0 Poly Haven maps + bespoke artwork
+ synthesized decals). Images are packed into the ``.blend`` so GLB exports
are 100% self-contained with zero runtime CDN calls.

Material naming contracts preserved for the client engine:
  * ``MAT_TeamColor``  — glossy clearcoat paint tinted at runtime per racer
  * ``MAT_TeamFabric`` — matte woven jersey tinted at runtime per racer
  * ``MAT_BoostPad``   — scrolling emissive boost-pad chevron texture
  * ``MAT_Palette``    — kept ONLY for backward-compatible graybox assets
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Iterable, Optional

import bpy
from mathutils import Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
TEX_FINAL_DIR = REPO_ROOT / "blender" / "textures" / "final"


def _load_image(filename: str, colorspace: str = "sRGB"):
    """Load an image from ``blender/textures/final/`` and reuse if already loaded."""
    path = TEX_FINAL_DIR / filename
    if not path.exists():
        raise FileNotFoundError(f"pbr_kit: missing texture {path}")
    name = path.stem
    existing = bpy.data.images.get(name)
    if existing is not None:
        try:
            existing.colorspace_settings.name = colorspace
        except Exception:
            pass
        return existing
    img = bpy.data.images.load(str(path), check_existing=True)
    img.name = name
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    try:
        img.pack()
    except Exception:
        pass
    return img


def _new_material(name: str, *, double_sided: bool = False):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (220, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _bsdf_of(mat):
    for node in mat.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            return node
    raise RuntimeError(f"Material {mat.name} has no Principled BSDF")


def _set_input(node, name: str, value) -> None:
    if name in node.inputs:
        node.inputs[name].default_value = value


def make_pbr_mat(
    name: str,
    *,
    color=(1.0, 1.0, 1.0),
    albedo: Optional[str] = None,
    normal: Optional[str] = None,
    normal_strength: float = 0.75,
    roughness_map: Optional[str] = None,
    roughness: float = 0.65,
    metallic: float = 0.0,
    emission: Optional[tuple[float, float, float]] = None,
    emission_map: Optional[str] = None,
    emission_strength: float = 0.0,
    coat: float = 0.0,
    coat_roughness: float = 0.1,
    specular: float = 0.5,
    alpha: float = 1.0,
    alpha_cutout: bool = False,
    alpha_threshold: float = 0.45,
    double_sided: bool = False,
    uv_scale: tuple[float, float] = (1.0, 1.0),
):
    """Create (or reuse) a glTF-clean Principled BSDF material."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = _new_material(name, double_sided=double_sided)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)

    _set_input(bsdf, "Base Color", (*color, 1.0))
    _set_input(bsdf, "Metallic", float(metallic))
    _set_input(bsdf, "Roughness", float(roughness))
    _set_input(bsdf, "Specular IOR Level", float(specular))
    _set_input(bsdf, "Coat Weight", float(coat))
    _set_input(bsdf, "Coat Roughness", float(coat_roughness))
    if alpha < 0.999:
        _set_input(bsdf, "Alpha", float(alpha))
        try:
            mat.blend_method = "BLEND"
        except Exception:
            pass

    uv_node = None
    mapping = None
    needs_uv = any((albedo, normal, roughness_map, emission_map))
    if needs_uv and (abs(uv_scale[0] - 1.0) > 1e-4 or abs(uv_scale[1] - 1.0) > 1e-4):
        uv_node = nt.nodes.new("ShaderNodeTexCoord")
        uv_node.location = (-700, 0)
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.location = (-500, 0)
        mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
        nt.links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    def _add_tex(filename: str, colorspace: str, y_off: float):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.location = (-260, y_off)
        tex.image = _load_image(filename, colorspace)
        tex.extension = "REPEAT"
        if mapping is not None:
            nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        return tex

    if albedo:
        tex = _add_tex(albedo, "sRGB", 260)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_cutout:
            thresh = nt.nodes.new("ShaderNodeMath")
            thresh.operation = "GREATER_THAN"
            thresh.location = (0, 120)
            thresh.inputs[1].default_value = float(alpha_threshold)
            nt.links.new(tex.outputs["Alpha"], thresh.inputs[0])
            nt.links.new(thresh.outputs["Value"], bsdf.inputs["Alpha"])
            tex.extension = "CLIP"
            try:
                mat.blend_method = "CLIP"
                mat.alpha_threshold = float(alpha_threshold)
            except Exception:
                pass

    if roughness_map:
        tex = _add_tex(roughness_map, "Non-Color", -20)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Roughness"])

    if normal:
        tex = _add_tex(normal, "Non-Color", -300)
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.location = (0, -300)
        nmap.inputs["Strength"].default_value = float(normal_strength)
        nt.links.new(tex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if emission_map:
        tex = _add_tex(emission_map, "sRGB", 520)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
        _set_input(bsdf, "Emission Strength", float(emission_strength if emission_strength > 0 else 1.5))
    elif emission is not None and emission_strength > 0:
        _set_input(bsdf, "Emission Color", (*emission, 1.0))
        _set_input(bsdf, "Emission Strength", float(emission_strength))

    return mat


def make_team_frame_mat():
    """Glossy clearcoat painted bike frame (tinted at runtime)."""
    return make_pbr_mat(
        "MAT_TeamColor",
        color=(0.90, 0.25, 0.30),
        roughness=0.22,
        metallic=0.22,
        coat=0.75,
        coat_roughness=0.08,
        specular=0.65,
    )


def make_team_fabric_mat(normal: Optional[str] = None):
    """Matte breathable cycling jersey fabric (tinted at runtime)."""
    return make_pbr_mat(
        "MAT_TeamFabric",
        color=(0.92, 0.26, 0.30),
        normal=normal,
        normal_strength=0.35,
        roughness=0.72,
        metallic=0.0,
        coat=0.0,
        specular=0.28,
    )


def make_boost_pad_mat():
    """Glowing animated chevron boost pad texture."""
    return make_pbr_mat(
        "MAT_BoostPad",
        albedo="boost_pad_arrow_hd.png",
        emission_map="boost_pad_arrow_hd.png",
        emission_strength=3.2,
        roughness=0.18,
        metallic=0.05,
        coat=0.6,
    )


def make_water_surface_mat(name: str = "MAT_Water_Seaside"):
    """Placeholder material replaced by custom animated GLSL water in Three.js."""
    return make_pbr_mat(
        name,
        color=(0.06, 0.52, 0.72),
        roughness=0.12,
        metallic=0.0,
        coat=0.85,
        coat_roughness=0.05,
        specular=0.85,
    )


def hex_to_linear(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    vals = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]

    def _srgb_to_lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (_srgb_to_lin(vals[0]), _srgb_to_lin(vals[1]), _srgb_to_lin(vals[2]))


class PbrGeo:
    """Shared-vertex mesh builder supporting multi-material + explicit UVs + smooth edges.

    Drop-in richer sibling of ``lowpoly.Geo``: every face stores ``(mat_name, uvs)``
    where ``uvs`` is a list of ``(u, v)`` pairs (one per vertex in the face).
    If ``uvs`` is omitted, a clean triplanar/box UV projection scaled by
    ``box_uv_scale`` is assigned automatically!
    """

    def __init__(self, default_box_uv: float = 0.5):
        self.verts: list[tuple[float, float, float]] = []
        self._vmap: dict[tuple[float, float, float], int] = {}
        self.faces: list[tuple[tuple[int, ...], str, list[tuple[float, float]]]] = []
        self.default_box_uv = default_box_uv
        self.vert_weights: dict[int, dict[str, float]] = {}

    def vert(self, p) -> int:
        key = (round(float(p[0]), 5), round(float(p[1]), 5), round(float(p[2]), 5))
        idx = self._vmap.get(key)
        if idx is None:
            idx = len(self.verts)
            self.verts.append((float(p[0]), float(p[1]), float(p[2])))
            self._vmap[key] = idx
        return idx

    def weight(self, vidx: int, weights: dict[str, float]) -> None:
        self.vert_weights[vidx] = dict(weights)

    def _auto_uvs(self, idxs: tuple[int, ...], scale: float) -> list[tuple[float, float]]:
        pts = [Vector(self.verts[i]) for i in idxs]
        n = Vector((0.0, 0.0, 0.0))
        for i in range(1, len(pts) - 1):
            n += (pts[i] - pts[0]).cross(pts[i + 1] - pts[0])
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        out = []
        for p in pts:
            if az >= ax and az >= ay:
                out.append((p.x * scale, p.y * scale))
            elif ax >= ay:
                out.append((p.y * scale, p.z * scale))
            else:
                out.append((p.x * scale, p.z * scale))
        return out

    def face(
        self,
        idxs: Iterable[int],
        mat: str,
        uvs: Optional[list[tuple[float, float]]] = None,
        uv_scale: Optional[float] = None,
    ) -> None:
        dedup: list[int] = []
        dedup_uv: list[tuple[float, float]] = []
        raw_idxs = list(idxs)
        raw_uvs = list(uvs) if uvs is not None else None
        for i, v in enumerate(raw_idxs):
            if not dedup or dedup[-1] != v:
                dedup.append(v)
                if raw_uvs is not None:
                    dedup_uv.append(raw_uvs[i])
        if len(dedup) >= 2 and dedup[0] == dedup[-1]:
            dedup.pop()
            if raw_uvs is not None:
                dedup_uv.pop()
        if len(dedup) < 3:
            return
        tup = tuple(dedup)
        if raw_uvs is None:
            sc = self.default_box_uv if uv_scale is None else uv_scale
            dedup_uv = self._auto_uvs(tup, sc)
        self.faces.append((tup, mat, dedup_uv))

    def quad(self, a, b, c, d, mat: str, uvs=None, uv_scale: Optional[float] = None) -> None:
        self.face((self.vert(a), self.vert(b), self.vert(c), self.vert(d)), mat, uvs, uv_scale)

    def tri(self, a, b, c, mat: str, uvs=None, uv_scale: Optional[float] = None) -> None:
        self.face((self.vert(a), self.vert(b), self.vert(c)), mat, uvs, uv_scale)

    def box(
        self,
        center,
        half,
        mat: str,
        *,
        rot_z: float = 0.0,
        uv_scale: Optional[float] = None,
        side_mat: Optional[str] = None,
        top_mat: Optional[str] = None,
        side_uvs_fit: bool = False,
    ) -> None:
        cx, cy, cz = center
        hx, hy, hz = half
        czr, szr = math.cos(rot_z), math.sin(rot_z)

        def _p(x, y, z):
            return (cx + x * czr - y * szr, cy + x * szr + y * czr, cz + z)

        c000 = self.vert(_p(-hx, -hy, -hz))
        c100 = self.vert(_p(hx, -hy, -hz))
        c110 = self.vert(_p(hx, hy, -hz))
        c010 = self.vert(_p(-hx, hy, -hz))
        c001 = self.vert(_p(-hx, -hy, hz))
        c101 = self.vert(_p(hx, -hy, hz))
        c111 = self.vert(_p(hx, hy, hz))
        c011 = self.vert(_p(-hx, hy, hz))

        sm = side_mat or mat
        tm = top_mat or mat
        fit_uv = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)] if side_uvs_fit else None
        self.face((c000, c100, c101, c001), sm, fit_uv, uv_scale)  # -Y
        self.face((c110, c010, c011, c111), sm, fit_uv, uv_scale)  # +Y
        self.face((c010, c000, c001, c011), sm, fit_uv, uv_scale)  # -X
        self.face((c100, c110, c111, c101), sm, fit_uv, uv_scale)  # +X
        self.face((c001, c101, c111, c011), tm, None, uv_scale)    # +Z
        self.face((c010, c110, c100, c000), mat, None, uv_scale)   # -Z

    def beveled_box(
        self,
        center,
        half,
        mat: str,
        bevel: float = 0.05,
        *,
        rot_z: float = 0.0,
        uv_scale: Optional[float] = None,
    ) -> None:
        """Plump chamfered box (closed shell, crisp highlights on stylized edges)."""
        cx, cy, cz = center
        hx, hy, hz = half
        b = min(bevel, hx * 0.42, hy * 0.42, hz * 0.42)
        if b < 1e-4:
            self.box(center, half, mat, rot_z=rot_z, uv_scale=uv_scale)
            return
        # Loft rounded rectangle cross-sections bottom->top
        czr, szr = math.cos(rot_z), math.sin(rot_z)

        def _rot(x, y, z):
            return (cx + x * czr - y * szr, cy + x * szr + y * czr, cz + z)

        def _ring(sx, sy, z, r):
            pts = []
            for ox, oy, a0 in (
                (sx - r, -sy + r, -math.pi * 0.5),
                (sx - r, sy - r, 0.0),
                (-sx + r, sy - r, math.pi * 0.5),
                (-sx + r, -sy + r, math.pi),
            ):
                for s in (0.0, 0.5, 1.0):
                    a = a0 + s * math.pi * 0.5
                    pts.append(_rot(ox + math.cos(a) * r, oy + math.sin(a) * r, z))
            return pts

        r_out = max(b * 0.72, 1e-4)
        r_in = max(b * 0.45, 1e-4)
        rings = [
            _ring(hx - b * 0.65, hy - b * 0.65, -hz, r_in),
            _ring(hx - b * 0.16, hy - b * 0.16, -hz + b * 0.24, r_out * 0.86),
            _ring(hx, hy, -hz + b, r_out),
            _ring(hx, hy, hz - b, r_out),
            _ring(hx - b * 0.16, hy - b * 0.16, hz - b * 0.24, r_out * 0.86),
            _ring(hx - b * 0.65, hy - b * 0.65, hz, r_in),
        ]
        self.loft_rings(rings, mat, cap_start=True, cap_end=True, uv_scale=uv_scale)

    def loft_rings(
        self,
        rings: list[list[tuple[float, float, float]]],
        mat: str,
        *,
        mats_per_band: Optional[list[str]] = None,
        closed_u: bool = False,
        cap_start: bool = False,
        cap_end: bool = False,
        uv_scale: Optional[float] = None,
        explicit_uv: bool = False,
        u_repeat: float = 1.0,
        v_repeat: float = 1.0,
    ) -> None:
        m = len(rings)
        n = len(rings[0])
        vidx = [[self.vert(p) for p in row] for row in rings]
        end_i = m if closed_u else m - 1
        for i in range(end_i):
            i2 = (i + 1) % m
            band_mat = mats_per_band[i] if mats_per_band else mat
            for j in range(n):
                j2 = (j + 1) % n
                uvs = None
                if explicit_uv:
                    v0 = i / max(1, m - 1) * v_repeat
                    v1 = (i + 1) / max(1, m - 1) * v_repeat
                    u0 = j / n * u_repeat
                    u1 = (j + 1) / n * u_repeat
                    uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
                self.face((vidx[i][j], vidx[i][j2], vidx[i2][j2], vidx[i2][j]), band_mat, uvs, uv_scale)
        if not closed_u:
            if cap_start:
                self.face(list(reversed(vidx[0])), mats_per_band[0] if mats_per_band else mat, None, uv_scale)
            if cap_end:
                self.face(vidx[-1], mats_per_band[-1] if mats_per_band else mat, None, uv_scale)

    def tube(
        self,
        points: list,
        radii: list[float] | float,
        segments: int,
        mat: str,
        *,
        cap_start: bool = True,
        cap_end: bool = True,
        closed: bool = False,
        uv_scale: Optional[float] = None,
        explicit_uv: bool = False,
        u_repeat: float = 1.0,
        v_repeat: float = 1.0,
    ) -> None:
        pts = [Vector(p) for p in points]
        n = len(pts)
        rads = [float(radii)] * n if isinstance(radii, (int, float)) else [float(r) for r in radii]
        rings = []
        prev_up = Vector((0.0, 0.0, 1.0))
        prev_tan = None
        for i in range(n):
            if closed:
                tan = (pts[(i + 1) % n] - pts[(i - 1) % n]).normalized()
            elif i == 0:
                tan = (pts[1] - pts[0]).normalized()
            elif i == n - 1:
                tan = (pts[-1] - pts[-2]).normalized()
            else:
                tan = (pts[i + 1] - pts[i - 1]).normalized()
            if prev_tan is None:
                up = prev_up if abs(tan.dot(prev_up)) < 0.92 else Vector((1.0, 0.0, 0.0))
                right = tan.cross(up).normalized()
                up = right.cross(tan).normalized()
            else:
                rot = prev_tan.rotation_difference(tan)
                up = (rot @ prev_up).normalized()
                right = tan.cross(up).normalized()
                up = right.cross(tan).normalized()
            prev_up = up
            prev_tan = tan
            r = rads[i]
            ring = []
            for s in range(segments):
                a = 2.0 * math.pi * s / segments
                pt = pts[i] + (right * math.cos(a) + up * math.sin(a)) * r
                ring.append((pt.x, pt.y, pt.z))
            rings.append(ring)
        self.loft_rings(
            rings,
            mat,
            closed_u=closed,
            cap_start=cap_start and not closed,
            cap_end=cap_end and not closed,
            uv_scale=uv_scale,
            explicit_uv=explicit_uv,
            u_repeat=u_repeat,
            v_repeat=v_repeat,
        )

    def sphere(
        self,
        center,
        rx: float,
        ry: float,
        rz: float,
        mat: str,
        *,
        segs: int = 16,
        rings: int = 10,
        uv_scale: Optional[float] = None,
    ) -> None:
        cx, cy, cz = center
        pole_s = self.vert((cx, cy, cz - rz))
        pole_n = self.vert((cx, cy, cz + rz))
        lat_rows = []
        for i in range(1, rings):
            phi = -math.pi * 0.5 + math.pi * i / rings
            cp, sp = math.cos(phi), math.sin(phi)
            row = []
            for j in range(segs):
                th = 2.0 * math.pi * j / segs
                row.append(self.vert((cx + rx * cp * math.cos(th), cy + ry * cp * math.sin(th), cz + rz * sp)))
            lat_rows.append(row)
        for j in range(segs):
            j2 = (j + 1) % segs
            self.face((pole_s, lat_rows[0][j2], lat_rows[0][j]), mat, None, uv_scale)
            self.face((pole_n, lat_rows[-1][j], lat_rows[-1][j2]), mat, None, uv_scale)
        for i in range(len(lat_rows) - 1):
            for j in range(segs):
                j2 = (j + 1) % segs
                self.face((lat_rows[i][j], lat_rows[i][j2], lat_rows[i + 1][j2], lat_rows[i + 1][j]), mat, None, uv_scale)

    def revolve_z(
        self,
        profile: list[tuple[float, float]],
        segments: int,
        mat: str | list[str],
        *,
        center=(0.0, 0.0, 0.0),
        sx: float = 1.0,
        sy: float = 1.0,
        closed: bool = False,
        cap_bottom: bool = False,
        cap_top: bool = False,
        uv_scale: Optional[float] = None,
        explicit_uv: bool = False,
        u_repeat: float = 1.0,
        v_repeat: float = 1.0,
    ) -> None:
        cx, cy, cz = center
        rings = []
        for r, z in profile:
            row = []
            for s in range(segments):
                a = 2.0 * math.pi * s / segments
                row.append((cx + r * sx * math.cos(a), cy + r * sy * math.sin(a), cz + z))
            rings.append(row)
        mats_band = mat if isinstance(mat, list) else None
        base_mat = mats_band[0] if mats_band else mat
        self.loft_rings(
            rings,
            base_mat,
            mats_per_band=mats_band,
            closed_u=closed,
            cap_start=cap_bottom,
            cap_end=cap_top,
            uv_scale=uv_scale,
            explicit_uv=explicit_uv,
            u_repeat=u_repeat,
            v_repeat=v_repeat,
        )

    def to_object(
        self,
        name: str,
        materials: dict,
        *,
        location=(0.0, 0.0, 0.0),
        smooth: bool = True,
        collection=None,
        recalc_normals: bool = True,
        armature_obj=None,
    ):
        """Convert accumulated geometry into a Blender Mesh object with clean UVs & materials."""
        import bmesh

        used_mats: list[str] = []
        mat_idx_map: dict[str, int] = {}
        for _idxs, mname, _uvs in self.faces:
            if mname not in mat_idx_map:
                mat_idx_map[mname] = len(used_mats)
                used_mats.append(mname)

        mesh = bpy.data.meshes.new(name)
        polys = [f[0] for f in self.faces]
        mesh.from_pydata(self.verts, [], polys)
        for mname in used_mats:
            mesh.materials.append(materials[mname])

        uv_layer = mesh.uv_layers.new(name="UVMap")
        uv_data = uv_layer.data
        for poly_i, (idxs, mname, uvs) in enumerate(self.faces):
            poly = mesh.polygons[poly_i]
            poly.material_index = mat_idx_map[mname]
            poly.use_smooth = smooth
            loop_start = poly.loop_start
            for k in range(len(idxs)):
                uv_data[loop_start + k].uv = uvs[k]

        if recalc_normals:
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(mesh)
            bm.free()

        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        obj.location = location
        target_coll = collection if collection is not None else bpy.context.scene.collection
        target_coll.objects.link(obj)

        if self.vert_weights:
            groups: dict[str, list[tuple[int, float]]] = {}
            for vi, wdict in self.vert_weights.items():
                for gname, w in wdict.items():
                    if w > 1e-4:
                        groups.setdefault(gname, []).append((vi, w))
            for gname, entries in groups.items():
                vg = obj.vertex_groups.new(name=gname)
                for vi, w in entries:
                    vg.add([vi], w, "REPLACE")

        if armature_obj is not None:
            mod = obj.modifiers.new(name="Armature", type="ARMATURE")
            mod.object = armature_obj
            obj.parent = armature_obj

        return obj
