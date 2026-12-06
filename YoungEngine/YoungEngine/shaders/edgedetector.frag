/*
REFERENCES
[1]  Saito, Takahashi - Comprehensible Rendering of 3-D Shapes (SIGGRAPH 1990)
[2]  Mitchell, Brennan, Card - Real-Time Image-Space Outlining for Non-Photorealistic Rendering (SIGGRAPH 2002 sketch)
[3]  Nienhaus, Doellner - Edge-Enhancement: An Algorithm for Real-Time Non-Photorealistic Rendering (Journal of WSCG 2003)
[4]  Hertzmann - Introduction to 3D Non-Photorealistic Rendering: Silhouettes and Outlines (SIGGRAPH 1999 course notes)
[5]  McGuire, Hughes - Hardware-Determined Feature Edges (NPAR 2004)
[6]  Isenberg, Freudenberg, Halper, Schlechtweg, Strothotte - A Developer's Guide to Silhouette Algorithms for
     Polygonal Models (IEEE Computer Graphics and Applications 2003)
[7]  Benard, Hertzmann - Line Drawings from 3D Models: A Tutorial (Foundations and Trends in Computer Graphics and
     Vision 2019)
[8]  Raskar, Cohen - Image Precision Silhouette Edges (I3D 1999)
[9]  Chen, Medioni - Object Modelling by Registration of Multiple Range Images (Image and Vision Computing 1992)
[10] Rusinkiewicz - A Symmetric Objective Function for ICP (SIGGRAPH 2019)
[11] Schied et al. - Spatiotemporal Variance-Guided Filtering (High Performance Graphics 2017), section 4.4 "Depth"
[12] Akenine-Moeller et al. - Texture Level of Detail Strategies for Real-Time Ray Tracing (Ray Tracing Gems, ch. 20, 2019)
[13] Microsoft - Rasterization Rules (Direct3D documentation), the top-left rule
*/

#version 450

//Reads two input buffers containing view-space positions and normals
//and decides whether the fragment belongs to an edge or not

/*
Types of edges:
    - outer silhouette (outline)
    - contour (change in depth)
    - crease (ridges or valleys, spots with high curvature)
*/

//Tests on this pixel (p) and one of its neighbours (q)

layout(set = 0, binding = 0) uniform CameraUniformBuffer {
    mat4 view;
    mat4 proj;
    vec3 position;
} camera;

//(view-space position (rgb), coverage (a))
layout(set = 1, binding = 0) uniform sampler2D gPosition;
//(view-space normal (rgb), how much the smoothed normal faces the camera (a))
layout(set = 1, binding = 1) uniform sampler2D gNormal;

layout(location = 0) in vec2 uv;
layout(location = 0) out vec4 outEdges;

//if false works on 4 orthogonal neighbours, if true works on all 8
const bool USE_DIAGONALS = false;
//how far from here the neighbours are
const int STEP = 1;

const int NEIGHBOUR_COUNT = USE_DIAGONALS ? 8 : 4;
const ivec2 OFFSETS[8] = ivec2[8](
    //the 4 orthogonal neighbours first
    ivec2( 1,  0), ivec2(-1,  0), ivec2( 0,  1), ivec2( 0, -1),
    ivec2( 1,  1), ivec2(-1,  1), ivec2( 1, -1), ivec2(-1, -1)
);

//how far (in pixels) a neighbour's point may lie from this pixel's face plane and still count as the same surface
const float CONTOUR_TOLERANCE = 1.5;
//how we measure distance from a plane
//  false - perpendicular to it
//  true - along the view ray
const bool MEASURE_ALONG_RAY = false;
//keeps the along-ray division away from 0 for a plane seen exactly edge-on
const float MIN_FACING = 1e-3;

//the threshold of crease consideration (anything lower isn't considered a crease)
const float CREASE_ANGLE_DEG = 30.0;
//which kind of creases we draw
const bool DRAW_RIDGES = true;
const bool DRAW_VALLEYS = true;
//which pixel of a crease gets it drawn
const bool CREASE_OWN_FACING = true;
const bool CREASE_OWN_GRAZING = false;
//how close two facings must be to count as a tie, settled by screen direction instead
const float CREASE_TIE_EPS = 1e-3;

//a storage structure for the pixel's data
struct Sample {
    vec3 P;         //view-space position
    vec3 N;         //view-space face normal (0.0 if covered == false)
    float nv;       //smooth dot(viewNormal, vecToCamera)
    bool covered;   //whether the pixel is on the object
};

Sample fetchSample(ivec2 pixel) {

    //we avoid filtering the texture as what's written in it is not color data, but geometry
    //[1] -> per-pixel geometry read back from G-buffers
    vec4 position = texelFetch(gPosition, pixel, 0);
    vec4 normal = texelFetch(gNormal, pixel, 0);

    Sample s;
    s.P = position.xyz;
    s.covered = position.a > 0.5;
    s.N = normal.xyz;
    s.nv = normal.a;

    return s;
}

//calculates how many view-space units one pixel at a given depth covers
//the camera's projection is frustum with the fov in effect accessible through proj
float pixelFootprint(float depth, float imageHeight) {

    //[12] -> the pixel spread angle 2 * tan(fov / 2) / height of ray cones
    return 2.0 * depth / (abs(camera.proj[1][1]) * imageHeight);
}

//distance between point a's triangle/plane and point b
float contourDistance(Sample a, Sample b) {

    //perpendicular distance (projection of the distance onto the plane's normal)
    //is 0 if b is on the same plane as a
    //is s * sin(theta) otherwise, where
    //  s - distance from a crease to b
    //  theta - angle between a's plane and b's plane
    //[9] -> point-to-plane distance
    float dist = abs(dot(a.N, b.P - a.P));

    if (MEASURE_ALONG_RAY) {
        //how much the view ray to b faces a's plane
        float facing = abs(dot(a.N, normalize(b.P)));
        //right-angle
        //  facing - cosine (longer side / hypotenuse)
        //  dist - longer side
        //[11] -> deviation from a local plane measured in depth
        dist /= max(facing, MIN_FACING);
        //now dist holds the hypotenuse
    }

    return dist;
}

//how much a pixel is facing the camera
float facingOf(Sample s) {

    //[4] -> the n.v term (normal against view direction)
    return dot(s.N, normalize(-s.P));
}

//how far in front of the camera the pixel's wiew-space point is
float depthOf(Sample s) {

    return -s.P.z;
}

//the angle between two pixel's face normals, in degrees
float angleBetweenDeg(Sample a, Sample b) {

    //[5] -> dihedral angle between adjacent face normals
    return degrees(acos(clamp(dot(a.N, b.N), -1.0, 1.0)));
}

void main() {

    //casting the fragcoord to integer as we don't want filtering
    //size of input textures must be the same as the output texture (gbuffers the same size as the screen)
    ivec2 size = textureSize(gPosition, 0);
    ivec2 p = ivec2(gl_FragCoord.xy);

    Sample center = fetchSample(p);

    //exiting early if the central pixel isn't part of the object
    if (!center.covered) {
        outEdges = vec4(0.0);
        return;
    }

    //Sampling neighbours, preparing for testing
    Sample neighbours[8];
    ivec2 offsets[8];

    for (int i = 0; i < NEIGHBOUR_COUNT; i++) {
        offsets[i] = OFFSETS[i] * STEP;
        //we don't want to read outside the image
        ivec2 q = clamp(p + offsets[i], ivec2(0), size - 1);
        neighbours[i] = fetchSample(q);
    }

    bool silhouette = false;
    bool contour = false;
    bool ridge = false;
    bool valley = false;

    //the size of a pixel at this depth in world units
    float footprint = pixelFootprint(depthOf(center), float(size.y));
    //how much this pixel's plane's face is turned toward the camera
    float centerFacing = facingOf(center);

    for (int i = 0; i < NEIGHBOUR_COUNT; i++) {

        Sample q = neighbours[i];

        //Silhouette test
        //If we find that a neighbour isn't even part of the object, we're at an edge
        //[1][2] -> outline from a coverage
        if (!q.covered) {
            silhouette = true;
            continue;
        }

        //Contour test
        //how much difference in view-space units between neighbours we tolerate
        float tolerance = CONTOUR_TOLERANCE * footprint * length(vec2(offsets[i]));
        //The difference in view-space units between the neighbours
        float cDistance = min(contourDistance(center, q), contourDistance(q, center));

        //Checking whether the neighbour is connected to the center
        //They're connected if the distance between them is smaller than the set tolerance
        //[4][8] -> a visible depth jump on a closed mesh is a contour
        if (!(cDistance < tolerance)) {
            //We want only one pixel to have the contour drawn, so just the closer one to the camera
            if (depthOf(center) < depthOf(q)) {
                contour = true;
            }

            //creases are between connected neighbours, no need to test for them otherwise
            continue;
        }

        //Crease test
        //the angle between neighbours must be of a certain value to count as crease
        //[5] crease edge, ridge vs valley
        if (angleBetweenDeg(center, q) < CREASE_ANGLE_DEG) continue;

        //if the normal and the position change points in the same direction we have a ridge
        //if the normal change points the other way than the position change we have a valley
        bool isRidge = dot(q.N - center.N, q.P - center.P) > 0.0;
        if (isRidge ? !DRAW_RIDGES : !DRAW_VALLEYS) continue;

        //determining the side of the crease each of the neighbours gets
        //if the direction is similar we choose based on position on-screen
        //[13] -> the same idea as the rasterizer's top-left rule
        float neighbourFacing = facingOf(q);
        bool isFacingSide;

        if (abs(centerFacing - neighbourFacing) > CREASE_TIE_EPS) {
            isFacingSide = centerFacing > neighbourFacing;
        } else {
            ivec2 offset = offsets[i];
            isFacingSide = offset.x > 0 || (offset.x == 0 && offset.y > 0);
        }

        if (isFacingSide ? CREASE_OWN_FACING : CREASE_OWN_GRAZING) {
            if (isRidge) ridge = true;
            else valley = true;
        }
    }

    outEdges = vec4(
        float(silhouette),
        float(contour),
        float(ridge),
        float(valley)
    );
}