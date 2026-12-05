#version 450

//Reads an input buffer containing view-space positions and normals
//and decides whether the fragment belongs to an edge or not

/*
Types of edges:
    - outer silhouette (outline)
    - contour (change in occlusion)
    - crease (ridges or valleys, spots with high curvature)
*/

//Tests on this pixel (p) and one of its neighbours (q)

//(view-space position (rgb), coverage (a))
layout(set = 1, binding = 0) uniform sampler2D gPosition;
//(view-space normal (rgb), how much the smoothed normal faces the camera (a))
layout(set = 1, binding = 1) uniform sampler2D gNormal;

layout(location = 0) in vec2 uv;
layout(location = 0) out vec4 outEdges;

//if false works on 4 orthogonal neighbors, if true works on all 8
const bool USE_DIAGONALS = false;
//how far from here the neighbors are
const int STEP = 1;

const int NEIGHBOUR_COUNT = USE_DIAGONALS ? 8 : 4;
const ivec2 OFFSETS[8] = ivec2[8](
    //the 4 orthogonal neighbors first
    ivec2( 1,  0), ivec2(-1,  0), ivec2( 0,  1), ivec2( 0, -1),
    ivec2( 1,  1), ivec2(-1,  1), ivec2( 1, -1), ivec2(-1, -1)
);

const float DEPTH_DIFF_SHOWN = 0.5;

//a storage structure for the pixel's data
struct Sample {
    vec3 P;         //view-space position
    vec3 N;         //view-space normal (0.0 if covered == false)
    float nv;       //smooth dot(viewNormal, vecToCamera)
    bool covered;   //whether the pixel is on the object
};

Sample fetchSample(ivec2 pixel) {

    //We avoid filtering the texture as what's written in it is not color data, but geometry
    vec4 position = texelFetch(gPosition, pixel, 0);
    vec4 normal = texelFetch(gNormal, pixel, 0);

    Sample s;
    s.P = position.xyz;
    s.covered = position.a > 0.5;
    s.N = normal.xyz;
    s.nv = normal.a;

    return s;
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

    //TEMP
    int coveredCount = 0;
    float maxDepthDiff = 0.0;

    for (int i = 0; i < NEIGHBOUR_COUNT; i++) {
        if (!neighbours[i].covered) continue;
        coveredCount++;
        maxDepthDiff = max(maxDepthDiff, abs(center.P.z - neighbours[i].P.z));
    }

    outEdges = vec4(
        float(coveredCount) / float(NEIGHBOUR_COUNT),
        clamp(maxDepthDiff / DEPTH_DIFF_SHOWN, 0.0, 1.0),
        0.0,
        0.0
    );
}