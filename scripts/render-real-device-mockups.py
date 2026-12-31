"""Render downloaded CC0 devices into aligned mockup layers.

Run with Blender 5.2: blender --background --factory-startup --python
scripts/render-real-device-mockups.py. See design/device-mockups/README.md.
"""
import bpy
import json
import math
import os
from pathlib import Path
from mathutils import Matrix, Vector
from bpy_extras.object_utils import world_to_camera_view

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'design/device-mockups/blender'
SOURCE = ROOT / 'design/device-mockups/sources'
PREVIEW = os.environ.get('MOCKUP_PREVIEW') == '1'
ONLY = os.environ.get('MOCKUP_DEVICE')
OUTPUT.mkdir(parents=True, exist_ok=True)

def material(name, color, metal=0, roughness=0.3):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    node = mat.node_tree.nodes.get('Principled BSDF')
    node.inputs['Base Color'].default_value = (*color, 1)
    node.inputs['Metallic'].default_value = metal
    node.inputs['Roughness'].default_value = roughness
    return mat

def special_material(name, shader):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    output = nodes.new('ShaderNodeOutputMaterial')
    node = nodes.new(shader)
    mat.node_tree.links.new(node.outputs[0], output.inputs['Surface'])
    return mat

def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.material_index = 0

def round_panel(name, width, height, radius, center, right, up, mat):
    pts = []
    for cx, cy, start in [(width/2-radius,height/2-radius,0),(-width/2+radius,height/2-radius,90),(-width/2+radius,-height/2+radius,180),(width/2-radius,-height/2+radius,270)]:
        for i in range(17):
            a = math.radians(start + i * 90 / 16)
            pts.append(center + right*(cx+radius*math.cos(a)) + up*(cy+radius*math.sin(a)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(pts, [], [list(range(len(pts)))])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    assign(obj, mat)
    corners = [center+right*x+up*y for x,y in [(-width/2,height/2),(width/2,height/2),(width/2,-height/2),(-width/2,-height/2)]]
    return obj, corners

def aim(obj, target):
    obj.rotation_euler = (Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()

def light(name, loc, energy, size, target):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = energy
    data.shape = 'DISK'
    data.size = size
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    aim(obj, target)

def build(kind):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE / ('smartphone.glb' if kind=='phone' else 'laptop.glb')))
    metal = material('Anodized graphite', (0.09,0.105,0.125), 0.85, 0.26)
    silver = material('Satin aluminum', (0.43,0.46,0.5), 0.9, 0.27)
    black = material('Black keycaps', (0.009,0.012,0.017), 0.12, 0.32)
    glass = material('Display glass', (0.001,0.002,0.004), 0, 0.16)
    glass.node_tree.nodes.get('Principled BSDF').inputs['Coat Weight'].default_value = 0.35
    if kind == 'phone':
        bpy.data.objects.remove(bpy.data.objects['smartphone_glass'], do_unlink=True)
        body = bpy.data.objects['smartphone_body']
        assign(body, metal)
        screen, corners = round_panel('Replaceable screen', .064,.136,.006,Vector((0,0,.0105)),Vector((1,0,0)),Vector((0,1,0)),glass)
        round_panel('Earpiece', .011,.0009,.0004,Vector((0,.071,.0106)),Vector((1,0,0)),Vector((0,1,0)),black)
        target = (0,0,.005)
    else:
        body = bpy.data.objects['laptop_body']
        assign(body, silver)
        body.data.materials.append(black)
        for face in body.data.polygons:
            c = body.matrix_world @ face.center
            if c.z > .0153 and c.y > -.060 and abs(c.x) < .15:
                face.material_index = 1
        assign(bpy.data.objects['laptop_lid'], metal)
        up = Vector((0,math.sin(math.radians(20)),math.cos(math.radians(20))))
        normal = Vector((0,-math.cos(math.radians(20)),math.sin(math.radians(20))))
        # The lid's display panel runs from 19.0 mm to 208.0 mm up the lid
        # from the hinge and ±151 mm across, its face 3.2 mm out. Centre the
        # screen on it, 0.4 mm above the face: further out, the angled view
        # sees it shifted off the panel and the bezel comes out uneven.
        center = Vector((0,.07112333,.0195)) + up*.1135 + normal*.0036
        screen, corners = round_panel('Replaceable screen', .288,.18,.002,center,Vector((1,0,0)),up,glass)
        target = (0,0,.105)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 16 if PREVIEW else 64
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = '8'
    scene.view_settings.view_transform = 'AgX'
    world = bpy.data.worlds.new('Studio ambient')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (.65,.72,.85,1)
    world.node_tree.nodes['Background'].inputs[1].default_value = .35
    scene.world = world
    light('Large softbox',(-.4,-.3,.65),45,.45,target)
    light('Edge softbox',(.4,.2,.4),35,.3,target)
    light('Front fill',(0,-.6,.35),10,.5,target)
    camdata = bpy.data.cameras.new('Mockup camera')
    cam = bpy.data.objects.new('Mockup camera',camdata)
    scene.collection.objects.link(cam)
    scene.camera = cam
    camdata.type = 'ORTHO'
    camdata.sensor_fit = 'HORIZONTAL'
    return scene,screen,corners,target

def render(scene, path):
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)

# Camera location, horizontal field width and roll in degrees. Keep the
# original reference views reproducible alongside the catalog views.
VIEWS = {
    'phone': {
        'front': ((0, 0, .5), .11, 0),
        'angle': ((.17, -.12, .5), .137, 0),
        'side': ((-.52, -.17, .43), .132, -12),
        'isometric': ((.29, -.48, .36), .145, 32),
    },
    'laptop': {
        'front': ((0, -.65, .36), .46, 0),
        'angle': ((.43, -.6, .35), .51, 0),
        'left': ((-.52, -.52, .25), .49, 0),
        'above': ((.10, -.47, .80), .65, 0),
    },
}

metadata_path = OUTPUT/'metadata.json'
metadata = json.loads(metadata_path.read_text()) if ONLY and metadata_path.exists() else {}
for kind in ['phone','laptop']:
    if ONLY and not ONLY.startswith(kind): continue
    scene,screen,corners,target = build(kind)
    body_objects = [o for o in scene.objects if o.type=='MESH' and o!=screen]
    original = {o.name:list(o.data.materials) for o in body_objects}
    original_indices = {o.name:[p.material_index for p in o.data.polygons] for o in body_objects}
    glass = screen.data.materials[0]
    holdout = special_material('Mask occluder','ShaderNodeHoldout')
    white = special_material('Screen mask','ShaderNodeEmission')
    for angle, (location, scale, roll) in VIEWS[kind].items():
        id = kind+'-'+angle
        if ONLY and ONLY != id: continue
        folder = OUTPUT/id
        folder.mkdir(exist_ok=True)
        if kind=='phone':
            # The side camera sees the entire edge softbox in the glass.
            # Move it off the reflection axis, restoring it for other views.
            edge = scene.objects['Edge softbox']
            edge.location = (.4, -.18 if angle == 'side' else .2, .4)
            aim(edge, target)
            scene.render.resolution_x,scene.render.resolution_y = (1000,1600) if angle=='front' else (1200,1600)
        else:
            scene.render.resolution_x,scene.render.resolution_y = 1600,1200
        scene.camera.location = location
        scene.camera.data.ortho_scale = scale
        scene.render.resolution_percentage = 50 if PREVIEW else 100
        aim(scene.camera,target)
        if kind == 'phone':
            direction = (Vector(target)-scene.camera.location).normalized()
            right = direction.cross(Vector((0,1,0))).normalized()
            up = right.cross(direction).normalized()
            scene.camera.rotation_euler = Matrix((right,up,-direction)).transposed().to_euler()
        if roll:
            scene.camera.rotation_euler.rotate_axis('Z', math.radians(roll))
        bpy.context.view_layer.update()
        width = int(scene.render.resolution_x*scene.render.resolution_percentage/100)
        height = int(scene.render.resolution_y*scene.render.resolution_percentage/100)
        pixels=[]
        for corner in corners:
            p=world_to_camera_view(scene,scene.camera,corner)
            pixels.append({'x':round(p.x*width,4),'y':round((1-p.y)*height,4)})
        if any(p['x'] < 0 or p['x'] > width or p['y'] < 0 or p['y'] > height for p in pixels):
            raise RuntimeError('Screen is clipped by the camera: '+id)
        metadata[id]={'width':width,'height':height,'corners':pixels,'screenAspect':.064/.136 if kind=='phone' else 1.6}
        for o in body_objects:
            o.data.materials.clear()
            for mat in original[o.name]:o.data.materials.append(mat)
            for face,index in zip(o.data.polygons,original_indices[o.name]):face.material_index=index
        assign(screen,glass)
        bpy.ops.wm.save_as_mainfile(filepath=str(folder/'scene.blend'))
        render(scene,folder/'base.png')
        for o in body_objects: assign(o,holdout)
        render(scene,folder/'glass.png')
        assign(screen,white)
        scene.view_settings.view_transform = 'Standard'
        render(scene,folder/'mask.png')
        scene.view_settings.view_transform = 'AgX'
        (folder/'metadata.json').write_text(json.dumps(metadata[id],indent=2)+'\n')
        print('COMPLETED',id,flush=True)
(OUTPUT/'metadata.json').write_text(json.dumps(metadata,indent=2)+'\n')
